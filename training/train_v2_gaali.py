"""Жинчин AI v2: gaali.mn албан ёсны монгол БТКУС + хос хэлний индекс (P_en + P_mn) сургалт.

v1-тэй харьцуулбал шинэ зүйлс:
    1. gaali.mn албан ёсны монгол БТКУС зам (5,612/5,613 код), 6,484 8 оронтой үндэсний код,
       94 бүлгийн албан ёсны монгол тайлбар (Chapter Notes).
    2. Хоёр цэвэр вектор индекс (P_en ба P_mn, тус бүр ~85 token) -> англи нарийвчлалыг
       алдахгүйгээр монгол хайлтыг огцом сайжруулна (max-similarity fusion).
    3. Бүх 96 бүлгийг хамарсан MN->EN хэл дамнасан хосууд + gaali.mn-ийн бодит монгол
       ангиллын жишээнүүд (leakage-гүй 75/25 split).

Ажиллуулах:
    python -m training.train_v2_gaali --out runs/v2_gaali --model-dir e5_jinchin_ft_v2
"""
import argparse
import json
import time
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from . import data, finetune, gaali, report, utf8_output
from .methods import E5, evaluate, load_e5
from .run import MONGOLIAN_10

K = 15


class DualE5:
    """Англи (P_en) ба Монгол (P_mn) хоёр тусдаа индексээс хайж дээд оноогоор нэгтгэнэ."""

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

    def search_scores(self, queries, mode="dual", batch_size=64):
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
        # dual: кирилл байвал max(S_en, S_mn), цэвэр латин бол S_en голчлон + S_mn бага жин эсвэл max
        return np.maximum(S_en, S_mn)

    def __call__(self, queries, mode="dual", k=100):
        S = self.search_scores(queries, mode=mode)
        return [self.codes[np.argsort(-row)[:k]].tolist() for row in S]


def parse_args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", default="runs/v2_gaali")
    p.add_argument("--model-dir", default="e5_jinchin_ft_v2")
    p.add_argument("--cache-dir", help="gaali_*.json cache хавтас (заавал биш)")
    p.add_argument("--epochs", type=int, default=3)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--mini-batch", type=int, default=32)
    p.add_argument("--lr", type=float, default=2e-5)
    p.add_argument("--max-per-code", type=int, default=40)
    p.add_argument("--n-mn", type=int, default=3000)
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

    # 1. Өгөгдөл: WCO + CROSS + HSCodeComp + gaali.mn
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
    mn_mt = pd.read_csv("outputs/mn_test_200_mt_draft.csv", dtype=str)

    # Save clean gaali.mn artifacts
    cat_df[["hs6", "text", "text_mn"]].to_csv(out / "hs6_passages_bilingual.csv", index=False, encoding="utf-8")
    (out / "gaali_btkus_meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    (out / "gaali_chapter_notes.json").write_text(json.dumps(chapter_notes, ensure_ascii=False, indent=2), encoding="utf-8")
    g_test.to_csv(out / "gaali_mn_test.csv", index=False, encoding="utf-8-sig")

    print(
        f"CROSS train_cap={len(train_cap):,} | val={len(val)} | test={len(test)} | "
        f"HSCodeComp={len(hscc)} | gaali train={len(g_train)} (raw {len(g_train_all)}) | "
        f"gaali test={len(g_test)} | catalog_mn={len(cat_mn_q):,} | notes={len(chapter_notes)}"
    )

    # 2. Монгол орчуулга (CROSS train-ээс 3,000 мөр)
    step("2. CROSS сургалтын 3,000 мөрийг монгол руу орчуулах (NLLB-200)")
    aug_src = train_cap.sample(n=min(a.n_mn, len(train_cap)), random_state=a.seed)
    (aug_mn,) = finetune.translate_to_mongolian(aug_src["description"], device=device)
    aug_df = aug_src.assign(description=aug_mn).reset_index(drop=True)

    # 3. Hard negatives (base multilingual-e5-base ашиглан P_en ба P_mn тус бүр дээр)
    step("3. Hard negatives олох (P_en ба P_mn)")
    base_model = load_e5(finetune.BASE_MODEL, device)
    base_dual = DualE5(base_model, CODES, TEXTS_EN, TEXTS_MN)

    train_cap["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, train_cap["description"].tolist(), train_cap["hs6"].tolist(), CODES, base_dual.P_en, device
    )
    aug_df["neg_hs6"] = finetune.mine_hard_negatives(
        base_model, aug_df["description"].tolist(), aug_df["hs6"].tolist(), CODES, base_dual.P_mn, device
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

    # Сургалтын бүх хосууд:
    # - CROSS EN -> EN passage (англи чанарыг хадгална)
    # - CROSS MN (NLLB) -> MN passage + EN passage (хоёр индекс хоёуланг нь сургана)
    # - gaali.mn албан ёсны 5,612 монгол нэр томьёо -> EN passage (бүх 96 бүлэгт MN<->EN alignment!)
    # - gaali.mn бодит монгол ангиллууд -> MN passage + EN passage (2x жин өгнө)
    rows = pd.concat(
        [
            finetune.training_rows(train_cap, MAP_EN),
            finetune.training_rows(aug_df, MAP_MN),
            finetune.training_rows(aug_df.head(1500), MAP_EN),
            finetune.training_rows(cat_mn_q, MAP_EN),
            finetune.training_rows(g_train_mn, MAP_MN),
            finetune.training_rows(g_train_en, MAP_EN),
        ],
        ignore_index=True,
    )
    print(f"Нийт сургалтын мөр: {len(rows):,}")

    # Санах ой чөлөөлөх
    del base_model, base_dual
    torch.cuda.empty_cache()

    # 4. Fine-tune v2
    step(f"4. Fine-tune v2 ({a.epochs} epoch, batch={a.batch}, mini_batch={a.mini_batch})")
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

    # 5. v2 ба v1-ийг бүх 5 тест дээр харьцуулах
    step("5. v2 ба v1-ийг бүх 5 тест дээр харьцуулах")
    EVAL = {
        "CROSS val (EN)": (val["description"].tolist(), val["hs6"].tolist()),
        "CROSS test (EN)": (test["description"].tolist(), test["hs6"].tolist()),
        "HSCodeComp (EN)": (hscc["query"].tolist(), hscc["hs6"].tolist()),
        "CROSS MN (MT)": (mn_mt["description_mn"].tolist(), mn_mt["hs6"].tolist()),
        "gaali.mn (Real MN)": (g_test["description"].tolist(), g_test["hs6"].tolist()),
    }

    v2_dual = DualE5(model, CODES, TEXTS_EN, TEXTS_MN)
    v1_model = load_e5("e5_jinchin_ft", device)
    v1_en = E5(v1_model, CODES, TEXTS_EN)

    comparisons = []
    for m_name, fn in [
        ("v1 (EN only)", lambda qs: v1_en(qs)),
        ("v2 (EN index)", lambda qs: v2_dual(qs, mode="en")),
        ("v2 (MN index)", lambda qs: v2_dual(qs, mode="mn")),
        ("v2 (Dual EN+MN)", lambda qs: v2_dual(qs, mode="dual")),
    ]:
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

    comp_df = pd.DataFrame(comparisons)
    comp_df.to_csv(out / "v2_comparison.csv", index=False)

    # MONGOLIAN_10 шалгалт
    qs10 = [q for q, _ in MONGOLIAN_10]
    r_v1 = v1_en(qs10)
    r_v2 = v2_dual(qs10, mode="dual")
    pos = lambda r, g: r.index(g) + 1 if g in r[:K] else "15+"
    mn10_df = pd.DataFrame([
        {
            "Монгол тайлбар": q,
            "Зөв код": g,
            "v1 rank": pos(a1, g),
            "v2 rank": pos(a2, g),
            "v2 1-р таамаг": f"{a2[0]} {MAP_MN[a2[0]].split(' > ')[-1][:45]}",
        }
        for (q, g), a1, a2 in zip(MONGOLIAN_10, r_v1, r_v2)
    ])
    mn10_df.to_csv(out / "mongolian_10_v1_vs_v2.csv", index=False, encoding="utf-8-sig")
    print("\n=== MONGOLIAN_10 (v1 vs v2 Dual) ===")
    print(mn10_df.to_string(index=False))

    # 6. Загвар ба embedding-үүдийг хадгалах
    step("6. v2 загвар ба хос embedding хадгалах")
    model.save(str(model_dir))
    np.save(out / "e5_ft_v2_passages_en.npy", v2_dual.P_en)
    np.save(out / "e5_ft_v2_passages_mn.npy", v2_dual.P_mn)
    (out / "search_config.json").write_text(
        json.dumps(
            {
                "method": "e5 fine-tuned v2 (dual EN+MN)",
                "hybrid": False,
                "dual_index": True,
                "k": K,
                "base_model": finetune.BASE_MODEL,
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
