"""Жинчин AI загварыг эхнээс нь сургаж, бүх аргыг харьцуулна.

    python -m training.run            # бүтэн ажиллагаа (NVIDIA GPU дээр ~10-25 минут)
    python -m training.run --quick    # шалгах горим: жижиг өгөгдөл, 1 epoch, runs/quick/ хавтсанд бичнэ
    python -m training.run --mini-batch 16 --gpu-mem 0.4   # GPU-г өөр програмтай хуваах (санах ойн 40%)

Алхмууд:
    1. Өгөгдөл ачаалж цэвэрлэнэ (training/data.py)
    2. Сургалтын 3,000 тайлбар ба тестийн 200 барааг монгол руу орчуулна (NLLB-200)
    3. Суурь аргуудыг үнэлнэ: TF-IDF + LogReg, BM25, e5 (fine-tune хийгээгүй), hybrid
    4. Hard negative олж e5-ийг fine-tune хийнэ (training/finetune.py)
    5. Fine-tuned загварыг үнэлж, эцсийн аргыг val дээр сонгоно (test дээр биш)
    6. Үр дүн, график, загвар, backend-ийн файлуудыг хадгална

Гаралт (--out, default outputs/):
    finetune_results.csv          бүх арга x 4 тестийн багц
    final_comparison.png          харьцуулалтын график
    training_loss.png             сургалтын loss
    mongolian_10_before_after.csv монгол 10 бараа, fine-tune хийхээс өмнө ба дараа
    scope_6_chapters.csv          84, 85, 87, 39, 61, 62-р бүлгийн оноо
    mn_test_200_mt_draft.csv      монгол тестийн машин орчуулга (гараар засах ноорог)
    candidates_ft_top15.jsonl     тестийн бараа бүрийн 15 нэр дэвшигч (агент хөгжүүлэх, үнэлэхэд)
    hs6_passages.csv, e5_ft_passages.npy, search_config.json   backend-д
    --model-dir (default e5_jinchin_ft/)   fine-tuned загвар (~1.1 GB)
"""
import argparse
import json
import time
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from . import data, finetune, report, utf8_output
from .methods import BM25, E5, TfidfLR, evaluate, load_e5, rrf

K = 15
MONGOLIAN_10 = [("Эрэгтэй хөвөн сүлжмэл футболк", "610910"), ("Зөөврийн компьютер", "847130"),
                ("Шаазан аяга", "691110"), ("Автомашины тоормосны колодк", "870830"),
                ("Ноолууран сүлжмэл цамц", "611012"), ("Ухаалаг гар утас", "851713"),
                ("Хүүхдийн хуванцар тоглоом машин", "950300"), ("Нарны зайн хавтан", "854143"),
                ("Шар айраг", "220300"), ("Портланд цемент", "252329")]
SCOPE = ("84", "85", "87", "39", "61", "62")


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", help="гаралтын хавтас (default: outputs, --quick үед runs/quick)")
    p.add_argument("--model-dir", help="загвар хадгалах хавтас (default: e5_jinchin_ft, --quick үед runs/quick/e5_jinchin_ft)")
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--batch", type=int, default=64, help='batch-ийн хэмжээ. Санах ой хүрэлцэхгүй бол үүнийг биш --mini-batch-ийг ашиглана')
    p.add_argument("--lr", type=float, default=2e-5)
    p.add_argument("--max-per-code", type=int, default=40, help="нэг кодод хамгийн ихдээ хэдэн жишээ")
    p.add_argument("--n-mn", type=int, default=3000, help="монгол руу орчуулах сургалтын тайлбарын тоо (0 = монголгүй)")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--mini-batch", type=int, help="batch-ийг ийм хэмжээгээр хувааж тооцно: үр дүн ижил, санах ой бага (жишээ: 16)")
    p.add_argument("--gpu-mem", type=float, help="GPU санах ойн дээд хувь, 0-1 (жишээ: 0.4; e5-base-д хамгийн багадаа ~9 GB). Тоглоом зэрэгт зай үлдээнэ")
    p.add_argument("--quick", action="store_true", help="жижиг өгөгдөл, 1 epoch: код ажиллаж байгааг шалгах")
    a = p.parse_args()
    a.out = Path(a.out or ("runs/quick" if a.quick else "outputs"))
    a.model_dir = Path(a.model_dir or (a.out / "e5_jinchin_ft" if a.quick else "e5_jinchin_ft"))
    if a.quick:
        a.epochs, a.n_mn = 1, min(a.n_mn, 100)
    return a


class Timer:
    def __init__(self):
        self.t0 = time.time()

    def step(self, title):
        print(f"\n[{(time.time() - self.t0) / 60:5.1f} мин] == {title} ==", flush=True)


def main():
    utf8_output()
    a = parse_args()
    warnings.filterwarnings("ignore")
    pd.set_option("display.width", 200)
    pd.set_option("display.max_colwidth", 60)
    a.out.mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda" and a.gpu_mem:
        # Хэтэрвэл удаан RAM руу шилжихийн оронд "out of memory" алдаа өгнө: --mini-batch-ийг багасгана
        torch.cuda.set_per_process_memory_fraction(a.gpu_mem)
    torch.manual_seed(a.seed)
    np.random.seed(a.seed)
    T = Timer()
    print("device:", device, "| out:", a.out, "| model:", a.model_dir, "| quick" if a.quick else "")

    # 1. Өгөгдөл
    T.step("1. Өгөгдөл ачаалж цэвэрлэх")
    cross, codes_df, hscc = data.load_cross(), data.load_codes(), data.load_hscodecomp()
    CODES, TEXTS = codes_df["hs6"].to_numpy(), codes_df["text"].tolist()
    TEXT = dict(zip(CODES, TEXTS))
    train, val, test = data.split_clean(cross, CODES)
    train_cap = data.cap_per_code(train, a.max_per_code, a.seed)
    if a.quick:
        train = train.sample(2000, random_state=a.seed)
        train_cap = train_cap.sample(800, random_state=a.seed)
        val, test = val.head(60), test.head(60)
        hscc = hscc.head(100)
    print(f"train: цэвэрлэсэн {len(train):,}, нэг кодод ≤{a.max_per_code} {len(train_cap):,} | "
          f"val {len(val)} | test {len(test)} | HSCodeComp {len(hscc)} | код {len(CODES):,}")
    codes_df.to_csv(a.out / "hs6_passages.csv", index=False)

    # 2. Монгол орчуулга
    T.step("2. Монгол орчуулга (NLLB-200)")
    aug_src = train_cap.sample(n=min(a.n_mn, len(train_cap)), random_state=a.seed)
    aug_mn, test_mn = finetune.translate_to_mongolian(aug_src["description"], test["description"], device=device)
    aug_src = aug_src.assign(description_mn=aug_mn)
    test = test.assign(description_mn=test_mn)
    test.assign(checked_by="")[["description", "description_mn", "hts10", "hs6", "checked_by"]] \
        .to_csv(a.out / "mn_test_200_mt_draft.csv", index=False, encoding="utf-8-sig")
    print(test[["description", "description_mn"]].head(5).to_string(index=False))

    EVAL = {
        "CROSS val": (val["description"].tolist(), val["hs6"].tolist()),
        "CROSS test": (test["description"].tolist(), test["hs6"].tolist()),
        "HSCodeComp": (hscc["query"].tolist(), hscc["hs6"].tolist()),
        "CROSS test MN (MT)": (test["description_mn"].tolist(), test["hs6"].tolist()),
    }
    RESULTS, RANKS = {}, {}

    def show(name):
        print(f"{name:30s} Top-1 %:", ", ".join(f"{ev} {RESULTS[(name, ev)]['Top-1'] * 100:.1f}" for ev in EVAL))

    def run(name, search):
        for ev, (qs, gold) in EVAL.items():
            RANKS[(name, ev)] = search(qs)
            RESULTS[(name, ev)] = evaluate(RANKS[(name, ev)], gold, K)
        show(name)

    def hybrid(name, x, y):
        """Хоёр аргын эрэмбийг RRF-ээр нэгтгэнэ (дахин хайхгүй, өмнөх үр дүнг ашиглана)."""
        for ev, (qs, gold) in EVAL.items():
            RANKS[(name, ev)] = rrf(RANKS[(x, ev)], RANKS[(y, ev)])
            RESULTS[(name, ev)] = evaluate(RANKS[(name, ev)], gold, K)
        show(name)

    # 3. Суурь аргууд
    T.step("3. Суурь аргууд")
    run("TF-IDF + LogReg", TfidfLR(train["description"], train["hs6"]))
    run("BM25", BM25(CODES, TEXTS))
    base = E5(load_e5(finetune.BASE_MODEL, device), CODES, TEXTS)
    run("e5 (no fine-tune)", base)
    hybrid("Hybrid BM25 + e5", "BM25", "e5 (no fine-tune)")

    # 4. Fine-tune
    T.step("4. Hard negative ба fine-tune")
    train_cap["neg_hs6"] = finetune.mine_hard_negatives(base.model, train_cap["description"].tolist(),
                                                        train_cap["hs6"].tolist(), CODES, base.P, device)
    print(f"Hard negative-ийн {(train_cap['neg_hs6'].str[:4] == train_cap['hs6'].str[:4]).mean():.0%}"
          " нь зөв кодтой ижил 4 оронтой дэд бүлгийнх")
    aug = train_cap.loc[aug_src.index].assign(description=aug_src["description_mn"])
    rows = pd.concat([finetune.training_rows(train_cap, TEXT), finetune.training_rows(aug, TEXT)], ignore_index=True)
    print(f"Сургалтын мөр: {len(rows):,} (англи {len(train_cap):,} + монгол {len(aug):,})")
    model, log = finetune.finetune(rows, val, CODES, TEXTS, epochs=a.epochs, batch=a.batch, lr=a.lr,
                                   seed=a.seed, device=device, work_dir=str(Path("runs") / "ckpt"),
                                   mini_batch=a.mini_batch)
    print(report.val_history(log).to_string(index=False))
    report.plot_loss(log, a.out / "training_loss.png")

    # 5. Fine-tuned загварыг үнэлэх
    T.step("5. Fine-tuned загварыг үнэлэх")
    ft = E5(model, CODES, TEXTS)
    run("e5 fine-tuned", ft)
    hybrid("Hybrid BM25 + e5 fine-tuned", "BM25", "e5 fine-tuned")
    # Эцсийн аргыг val дээр сонгоно: Recall@15 (агентын дээд хязгаар), тэнцвэл Top-1
    best = max(["e5 fine-tuned", "Hybrid BM25 + e5 fine-tuned"],
               key=lambda m: (RESULTS[(m, "CROSS val")]["Recall@15"], RESULTS[(m, "CROSS val")]["Top-1"]))
    print("Val дээр сонгосон эцсийн арга:", best)

    # 6. Үр дүн ба хадгалах
    T.step("6. Үр дүн ба хадгалах")
    methods = ["TF-IDF + LogReg", "BM25", "e5 (no fine-tune)", "Hybrid BM25 + e5",
               "e5 fine-tuned", "Hybrid BM25 + e5 fine-tuned"]
    res = report.results_table(RESULTS, methods, list(EVAL))
    res.to_csv(a.out / "finetune_results.csv")
    for ev in EVAL:
        print(f"\n--- {ev} ---\n" + res.xs(ev, level="Test set").to_string())
    panels = ["CROSS test", "HSCodeComp", "CROSS test MN (MT)"]
    report.plot_comparison(res, methods, panels, a.out / "final_comparison.png")

    pos = lambda r, g: r.index(g) + 1 if g in r[:K] else None
    qs = [q for q, _ in MONGOLIAN_10]
    mn_df = pd.DataFrame([{"Монгол тайлбар": q, "Зөв код": g,
                           "Өмнө (e5)": pos(b, g) or "15+", "Дараа (fine-tuned)": pos(f, g) or "15+",
                           "Fine-tuned 1-р таамаг": f"{f[0]} {TEXT[f[0]].split(' > ')[-1][:45]}"}
                          for (q, g), b, f in zip(MONGOLIAN_10, base(qs), ft(qs))])
    mn_df.to_csv(a.out / "mongolian_10_before_after.csv", index=False, encoding="utf-8-sig")
    top10 = lambda col: sum(isinstance(x, int) and x <= 10 for x in mn_df[col])
    print(f"\nМонгол 10 бараа, эхний 10-д: өмнө {top10('Өмнө (e5)')}/10 -> дараа {top10('Дараа (fine-tuned)')}/10")

    # Алдааны төрөл (CROSS test): 15-д байгаа ч 1-р биш бол агент засах боломжтой
    qs, gold = EVAL["CROSS test"]
    ranks = RANKS[(best, "CROSS test")]
    top1_ok = sum(bool(r) and r[0] == g for r, g in zip(ranks, gold))
    in15 = sum(g in r[:K] for r, g in zip(ranks, gold)) - top1_ok
    wrong = [(r, g) for r, g in zip(ranks, gold) if not (r and r[0] == g)]
    same4 = np.mean([bool(r) and r[0][:4] == g[:4] for r, g in wrong]) if wrong else 0
    print(f"CROSS test: Top-1 зөв {top1_ok}, 15-д байгаа ч 1-р биш {in15}, 15-д ороогүй {len(gold) - top1_ok - in15};"
          f" буруу эхний таамгийн {same4:.0%} нь зөв 4 оронтой дэд бүлэгт")

    scope = []
    for ev in panels:
        qs, gold = EVAL[ev]
        keep = [g[:2] in SCOPE for g in gold]
        for m in ["e5 (no fine-tune)", best]:
            r = evaluate([x for x, k in zip(RANKS[(m, ev)], keep) if k], [g for g, k in zip(gold, keep) if k], K)
            scope.append({"Test set": ev, "Method": m, "n (6 бүлэг)": r["n"],
                          "Top-1 (6 бүлэг)": round(r["Top-1"] * 100, 1), "Top-1 (бүгд)": res.loc[(m, ev), "Top-1"],
                          "Recall@15 (6 бүлэг)": round(r["Recall@15"] * 100, 1),
                          "Recall@15 (бүгд)": res.loc[(m, ev), "Recall@15"]})
    pd.DataFrame(scope).to_csv(a.out / "scope_6_chapters.csv", index=False)

    model.save(str(a.model_dir))
    np.save(a.out / "e5_ft_passages.npy", ft.P)
    with open(a.out / "candidates_ft_top15.jsonl", "w", encoding="utf-8") as f:
        for ev in panels:
            qs, gold = EVAL[ev]
            for q, g, r in zip(qs, gold, RANKS[(best, ev)]):
                f.write(json.dumps({"set": ev, "query": q, "gold_hs6": g,
                                    "candidates": [{"hs6": c, "text": TEXT[c]} for c in r[:K]]},
                                   ensure_ascii=False) + "\n")
    with open(a.out / "search_config.json", "w") as f:
        json.dump({"method": best, "hybrid": best.startswith("Hybrid"), "k": K,
                   "base_model": finetune.BASE_MODEL, "epochs": a.epochs, "batch": a.batch, "lr": a.lr,
                   "max_per_code": a.max_per_code, "n_mongolian_aug": len(aug)}, f, indent=2)
    T.step(f"Дууслаа: {a.out}/, загвар {a.model_dir}/")


if __name__ == "__main__":
    main()
