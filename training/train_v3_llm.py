"""Жинчин AI v3: LLM монгол орчуулга (NLLB-200-гүй) + gaali.mn + хос индекс сургалт.

Ажиллуулах:
    python -m training.train_v3_llm --out runs/v3_llm --model-dir e5_jinchin_ft_v3
"""
import argparse
import json
import re
import time
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from . import data, finetune, gaali, llm_translate, report, utf8_output
from .methods import E5, evaluate, load_e5
from .run import MONGOLIAN_10

K = 15
CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")


class DualE5:
    """Англи (P_en) ба Монгол (P_mn) хос индекс — production Searcher-тэй ижил жинтэй нэгтгэл."""

    def __init__(self, model, codes, texts_en, texts_mn, batch_size=64):
        self.model = model
        self.codes = np.asarray(codes)
        self.P_en = model.encode(
            ["passage: " + t for t in texts_en],
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        self.P_mn = model.encode(
            ["passage: " + (t if t else te) for t, te in zip(texts_mn, texts_en)],
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )

    def search_scores(self, queries, mode="weighted", w_cyr=0.65, w_lat=0.90, batch_size=64):
        Q = self.model.encode(
            ["query: " + str(q) for q in queries],
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        S_en = Q @ self.P_en.T
        if mode == "en":
            return S_en
        S_mn = Q @ self.P_mn.T
        if mode == "mn":
            return S_mn
        if mode == "max":
            return np.maximum(S_en, S_mn)
        weights = np.array([w_cyr if CYRILLIC_RE.search(str(q)) else w_lat for q in queries], dtype=np.float32)[:, None]
        return weights * S_en + (1.0 - weights) * S_mn

    def __call__(self, queries, mode="weighted", k=100, **kw):
        S = self.search_scores(queries, mode=mode, **kw)
        return [self.codes[np.argsort(-row)[:k]].tolist() for row in S]


def parse_args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", default="runs/v3_llm")
    p.add_argument("--model-dir", default="e5_jinchin_ft_v3")
    p.add_argument("--cache-dir", help="gaali_*.json cache хавтас")
    p.add_argument("--train-mn-model", default="gemini-3.8-flash")
    p.add_argument("--test-mn-model", default="gemini-3.1-pro-preview")
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--mini-batch", type=int, default=32)
    p.add_argument("--lr", type=float, default=2e-5)
    p.add_argument("--max-per-code", type=int, default=40)
    p.add_argument("--n-mn", type=int, default=3000)
    p.add_argument("--n-mn-cross", type=int, default=2000)
    p.add_argument("--seed", type=int, default=42)
    return p.parse_args()


def main():
    utf8_output()
    warnings.filterwarnings("ignore")
    a = parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    model_dir = Path(a.model_dir)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(a.seed)
    np.random.seed(a.seed)
    t0 = time.time()

    def step(msg):
        print(f"\n[{(time.time() - t0)/60:5.1f} мин] == {msg} ==", flush=True)

    print(f"device={device} | out={out} | model_dir={model_dir} | epochs={a.epochs} | batch={a.batch}/{a.mini_batch}")

    # 1. Өгөгдөл
    step("1. Өгөгдөл ачаалах (CROSS + HSCodeComp + gaali.mn)")
    wco_df = pd.read_csv("outputs/hs6_passages.csv", dtype=str)
    hs_rec, cls_rec = gaali.fetch_gaali_raw(cache_dir=a.cache_dir)
    cat_df, meta, chapter_notes = gaali.build_gaali_catalog(hs_rec, wco_df)
    g_train_all, g_test = gaali.build_gaali_classifications(cls_rec, wco_df["hs6"], seed=a.seed, test_frac=0.25)
    g_train = data.cap_per_code(g_train_all, max_per_code=10, seed=a.seed)
    cat_mn_q = gaali.build_catalog_mn_queries(cat_df, meta)

    CODES = cat_df["hs6"].to_numpy()
    TEXTS_EN = cat_df["text"].tolist()
    TEXTS_MN = [t if t else te for t, te in zip(cat_df["text_mn"].tolist(), TEXTS_EN)]
    MAP_EN = dict(zip(CODES, TEXTS_EN))
    MAP_MN = dict(zip(CODES, TEXTS_MN))

    cross = data.load_cross()
    hscc = data.load_hscodecomp()
    train, val, test = data.split_clean(cross, CODES)
    train_cap = data.cap_per_code(train, a.max_per_code, a.seed)
    mn_old = pd.read_csv("outputs/mn_test_200_mt_draft.csv", dtype=str)

    # 2. LLM монгол орчуулга (кэштэй)
    step("2. LLM монгол орчуулга (кэшээс эсвэл Gemini API)")
    test_mn = llm_translate.translate_batch_cached(
        test["description"].tolist(),
        out / "test_200_mn_pro.jsonl",
        model=a.test_mn_model,
        batch_size=20,
        workers=4,
        thinking=None,
    )
    mn_llm = test.assign(description_mn=test_mn, checked_by="")[
        ["description", "description_mn", "hts10", "hs6", "checked_by"]
    ]
    mn_llm.to_csv(out / "mn_test_200_llm_draft.csv", index=False, encoding="utf-8-sig")

    aug_src = train_cap.sample(n=min(a.n_mn, len(train_cap)), random_state=a.seed)
    aug_mn = llm_translate.translate_batch_cached(
        aug_src["description"].tolist(),
        out / "train_3000_mn_flash.jsonl",
        model=a.train_mn_model,
        batch_size=25,
        workers=6,
        thinking=0,
    )
    aug_df = aug_src.assign(description=aug_mn).reset_index(drop=True)

    # 3. Hard negatives (base multilingual-e5-base)
    step("3. Hard negatives олох (P_en ба P_mn)")
    base_model = load_e5(finetune.BASE_MODEL, device)
    base_dual = DualE5(base_model, CODES, TEXTS_EN, TEXTS_MN)

    train_cap["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, train_cap["description"].tolist(), train_cap["hs6"].tolist(), CODES, base_dual.P_en, device
    )
    aug_df["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, aug_df["description"].tolist(), aug_df["hs6"].tolist(), CODES, base_dual.P_mn, device
    )
    aug_cross = aug_df.head(min(a.n_mn_cross, len(aug_df))).copy()
    aug_cross["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, aug_cross["description"].tolist(), aug_cross["hs6"].tolist(), CODES, base_dual.P_en, device
    )
    cat_mn_q["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, cat_mn_q["description"].tolist(), cat_mn_q["hs6"].tolist(), CODES, base_dual.P_en, device
    )
    g_train_mn = g_train.copy()
    g_train_mn["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, g_train_mn["description"].tolist(), g_train_mn["hs6"].tolist(), CODES, base_dual.P_mn, device
    )
    g_train_en = g_train.copy()
    g_train_en["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, g_train_en["description"].tolist(), g_train_en["hs6"].tolist(), CODES, base_dual.P_en, device
    )

    rows = pd.concat(
        [
            finetune.training_rows(train_cap, MAP_EN),
            finetune.training_rows(aug_df, MAP_MN),
            finetune.training_rows(aug_cross, MAP_EN),
            finetune.training_rows(cat_mn_q, MAP_EN),
            finetune.training_rows(g_train_mn, MAP_MN),
            finetune.training_rows(g_train_en, MAP_EN),
        ],
        ignore_index=True,
    )
    print(f"Нийт сургалтын мөр: {len(rows):,}")

    del base_model, base_dual
    torch.cuda.empty_cache()

    # 4. Fine-tune v3
    step(f"4. Fine-tune v3 ({a.epochs} epoch, batch={a.batch}, mini_batch={a.mini_batch})")
    model, log = finetune.finetune(
        rows,
        val,
        CODES,
        TEXTS_EN,
        epochs=a.epochs,
        batch=a.batch,
        lr=a.lr,
        seed=a.seed,
        device=device,
        work_dir=str(out / "ckpt"),
        mini_batch=a.mini_batch,
    )
    print(report.val_history(log).to_string(index=False))
    report.plot_loss(log, out / "training_loss.png")
    (out / "log_history.json").write_text(json.dumps(log, indent=2), encoding="utf-8")

    # 5. v2 vs v3 бүх тест дээр харьцуулах
    step("5. v2 vs v3 харьцуулалт (production weighted fusion)")
    EVAL = {
        "CROSS val (EN)": (val["description"].tolist(), val["hs6"].tolist()),
        "CROSS test (EN)": (test["description"].tolist(), test["hs6"].tolist()),
        "HSCodeComp (EN)": (hscc["query"].tolist(), hscc["hs6"].tolist()),
        "CROSS MN (LLM)": (mn_llm["description_mn"].tolist(), mn_llm["hs6"].tolist()),
        "CROSS MN (NLLB old)": (mn_old["description_mn"].tolist(), mn_old["hs6"].tolist()),
        "gaali.mn (Real MN)": (g_test["description"].tolist(), g_test["hs6"].tolist()),
    }

    v3_dual = DualE5(model, CODES, TEXTS_EN, TEXTS_MN)
    models_to_eval = [
        ("v3 (EN index)", lambda qs: v3_dual(qs, mode="en")),
        ("v3 (MN index)", lambda qs: v3_dual(qs, mode="mn")),
        ("v3 (Dual weighted)", lambda qs: v3_dual(qs, mode="weighted")),
    ]
    if Path("e5_jinchin_ft_v2").exists():
        v2_model = load_e5("e5_jinchin_ft_v2", device)
        v2_dual = DualE5(v2_model, CODES, TEXTS_EN, TEXTS_MN)
        models_to_eval.insert(0, ("v2 (Dual weighted)", lambda qs: v2_dual(qs, mode="weighted")))
        models_to_eval.insert(0, ("v2 (EN index)", lambda qs: v2_dual(qs, mode="en")))
    if Path("e5_jinchin_ft").exists():
        v1_model = load_e5("e5_jinchin_ft", device)
        v1_en = E5(v1_model, CODES, TEXTS_EN)
        models_to_eval.insert(0, ("v1 (EN only)", lambda qs: v1_en(qs)))

    comparisons = []
    for m_name, fn in models_to_eval:
        print(f"\n--- {m_name} ---")
        for ev_name, (qs, gold) in EVAL.items():
            r = evaluate(fn(qs), gold, K)
            comparisons.append({
                "Method": m_name,
                "Test set": ev_name,
                "n": r["n"],
                "Top-1": round(r["Top-1"] * 100, 1),
                "Top-3": round(r["Top-3"] * 100, 1),
                "Top-10": round(r["Top-10"] * 100, 1),
                "Recall@15": round(r["Recall@15"] * 100, 1),
                "2-digit": round(r["2-digit"] * 100, 1),
                "4-digit": round(r["4-digit"] * 100, 1),
            })
            print(
                f"  {ev_name:20s} | Top-1={r['Top-1']*100:5.1f}% | Top-3={r['Top-3']*100:5.1f}% | "
                f"R@15={r['Recall@15']*100:5.1f}% | 2d={r['2-digit']*100:5.1f}% | 4d={r['4-digit']*100:5.1f}%"
            )

    pd.DataFrame(comparisons).to_csv(out / "v3_comparison.csv", index=False)

    # MONGOLIAN_10
    qs10 = [q for q, _ in MONGOLIAN_10]
    r_v3 = v3_dual(qs10, mode="weighted")
    r_v2 = v2_dual(qs10, mode="weighted") if Path("e5_jinchin_ft_v2").exists() else r_v3
    pos = lambda r, g: r.index(g) + 1 if g in r[:K] else "15+"
    mn10_df = pd.DataFrame([
        {
            "Монгол тайлбар": q,
            "Зөв код": g,
            "v2 rank": pos(a2, g),
            "v3 rank": pos(a3, g),
            "v3 1-р таамаг": f"{a3[0]} {MAP_MN[a3[0]].split(' > ')[-1][:45]}",
        }
        for (q, g), a2, a3 in zip(MONGOLIAN_10, r_v2, r_v3)
    ])
    mn10_df.to_csv(out / "mongolian_10_v2_vs_v3.csv", index=False, encoding="utf-8-sig")
    print("\n=== MONGOLIAN_10 (v2 vs v3 Dual) ===")
    print(mn10_df.to_string(index=False))

    # 6. Хадгалах
    step("6. v3 загвар ба хос embedding хадгалах")
    model.save(str(model_dir))
    np.save(out / "e5_ft_v3_passages_en.npy", v3_dual.P_en)
    np.save(out / "e5_ft_v3_passages_mn.npy", v3_dual.P_mn)
    (out / "search_config.json").write_text(
        json.dumps(
            {
                "method": "e5 fine-tuned v3 (LLM MN + dual EN+MN)",
                "hybrid": False,
                "dual_index": True,
                "k": K,
                "base_model": finetune.BASE_MODEL,
                "mn_translator_train": a.train_mn_model,
                "mn_translator_test": a.test_mn_model,
                "epochs": a.epochs,
                "batch": a.batch,
                "lr": a.lr,
                "max_per_code": a.max_per_code,
                "n_train_rows": len(rows),
                "gaali_codes": len(meta),
                "gaali_chapter_notes": len(chapter_notes),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    step(f"Дууслаа! {out}/ ба {model_dir}/")


if __name__ == "__main__":
    main()
