"""Хайлт, шууд LLM, GIR агентыг ижил бараан дээр харьцуулна -> outputs/agent_results.csv

    python -m training.eval_agent [--limit 20]

backend/.env-ийн JINCHIN_LLM_API_KEY хэрэгтэй. Үр дүнг runs/agent_eval/-д кэшлэнэ.
"""
import argparse
import json
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

from . import data, utf8_output

ROOT = Path(__file__).resolve().parents[1]
BARE_PROMPT = ("You are a customs classification expert. Give the 6-digit Harmonized System (HS 2022) code "
               "for this product.\nProduct: {desc}\nReturn JSON: {{\"code\": \"6 digits\"}}")


def load_sets(limit, seed):
    cross = data.load_cross()
    test = cross[cross["split"] == "test"]
    mt = pd.read_csv(ROOT / "outputs" / "mn_test_200_llm_draft.csv", dtype=str)
    gaali = pd.read_csv(ROOT / "outputs" / "gaali_mn_test.csv", dtype=str)
    hscc = data.load_hscodecomp().sample(200, random_state=seed)
    sets = {
        "CROSS test (EN)": list(zip(test["description"], test["hs6"])),
        "CROSS test (MN, LLM орчуулга)": list(zip(mt["description_mn"], mt["hs6"])),
        "gaali.mn (MN, бодит)": list(zip(gaali["description"], gaali["hs6"])),
        "HSCodeComp (EN, 200)": list(zip(hscc["query"], hscc["hs6"])),
    }
    return {k: v[:limit] if limit else v for k, v in sets.items()}


def main():
    utf8_output()
    p = argparse.ArgumentParser()
    p.add_argument("--limit", type=int, help="багц бүрээс хэдэн бараа (туршилт)")
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--cache", default="agent_eval", help="runs/ доторх кэш хавтас")
    p.add_argument("--bare-cache", help="өмнөх runs/ кэшээс bare LLM үр дүнг дахин ашиглах")
    p.add_argument("--out", default="agent_results.csv")
    a = p.parse_args()

    from backend import app as backend_app
    from backend.agent import _gemini_json

    backend_app.load_model()
    searcher, agent = backend_app.state["searcher"], backend_app.state["agent"]
    if not agent.enabled:
        raise SystemExit("backend/.env-д JINCHIN_LLM_API_KEY алга.")
    valid = set(searcher.codes)
    print("model:", backend_app.state["info"]["model"], "| LLM:", agent.model)

    cache_dir = ROOT / "runs" / a.cache
    cache_dir.mkdir(parents=True, exist_ok=True)
    bare_map = {}
    if a.bare_cache:
        for pth in (ROOT / "runs" / a.bare_cache).glob("*.jsonl"):
            for line in pth.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                r = json.loads(line)
                if r.get("bare"):
                    bare_map[(r["description"], r["gold"])] = r["bare"]
    lock = threading.Lock()

    def bare_llm(desc):
        for attempt in range(4):
            try:
                res = _gemini_json(agent.api_key, agent.model, BARE_PROMPT.format(desc=desc))
                return re.sub(r"\D", "", str(res.get("code") or ""))[:6]
            except Exception:
                time.sleep(5 * (attempt + 1))
        return ""

    def run_agent(desc, cands):
        for attempt in range(4):   # агент алдаа гарвал хайлтын код руу буцдаг: тэр тохиолдолд дахин оролдоно
            out = agent.classify_one(desc, cands)
            if out.get("decided_by") == "agent":
                return out
            time.sleep(5 * (attempt + 1))
        return out

    rows = []
    for name, items in load_sets(a.limit, a.seed).items():
        cache = cache_dir / (re.sub(r"\W+", "_", name).strip("_") + ".jsonl")
        done = {}
        if cache.exists():
            for line in cache.read_text(encoding="utf-8").splitlines():
                r = json.loads(line)
                done[(r["description"], r["gold"])] = r
        todo = [(d, g) for d, g in items if (d, g) not in done]
        print(f"\n== {name}: {len(items)} бараа, шинээр {len(todo)} ==", flush=True)

        cands = searcher.search_batch([d for d, _ in todo], k=15) if todo else []
        t0 = time.time()

        def one(i):
            (desc, gold), c = todo[i], cands[i]
            t = time.time()
            out = run_agent(desc, c)
            agent_s = time.time() - t
            r = {"description": desc, "gold": gold,
                 "retrieval": c[0]["hs6"], "in_top15": gold in {x["hs6"] for x in c},
                 "bare": bare_map.get((desc, gold)) or bare_llm(desc),
                 "agent": out["code"], "decided_by": out.get("decided_by"),
                 "confidence": out.get("confidence"), "needs_review": out.get("needs_review"),
                 "clarify": bool(out.get("clarifying_question")),
                 "tools": [s["tool"] for s in out.get("steps", [])], "agent_seconds": round(agent_s, 2),
                 "search_top": out.get("search_top")}
            with lock:
                with open(cache, "a", encoding="utf-8") as f:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
            return r

        with ThreadPoolExecutor(a.workers) as ex:
            for n, r in enumerate(ex.map(one, range(len(todo))), start=1):
                done[(r["description"], r["gold"])] = r
                if n % 25 == 0 or n == len(todo):
                    print(f"  {n}/{len(todo)}  {(time.time() - t0) / 60:.1f} мин", flush=True)

        for d, g in items:
            rows.append({"set": name, **done[(d, g)]})

    df = pd.DataFrame(rows)
    acc = lambda pred, gold, n: float((pred.str[:n] == gold.str[:n]).mean() * 100)
    out = []
    m_tag = backend_app.state["info"]["model"]
    ret_label = "Хайлт (e5 v3)" if "v3" in m_tag else ("Хайлт (e5 v2)" if "v2" in m_tag else "Хайлт (e5)")
    for name, g in df.groupby("set", sort=False):
        for method, col in [(ret_label, "retrieval"), ("Шууд LLM (хайлтгүй)", "bare"), ("Жинчин AI агент", "agent")]:
            row = {"Test set": name, "Method": method, "n": len(g),
                   "6 орон": round(acc(g[col], g["gold"], 6), 1),
                   "4 орон": round(acc(g[col], g["gold"], 4), 1),
                   "2 орон": round(acc(g[col], g["gold"], 2), 1)}
            if col == "bare":
                row["Байхгүй код %"] = round(float((~g[col].isin(valid)).mean() * 100), 1)
            if col == "agent":
                ok = g[~g["needs_review"].astype(bool)]
                row["Шалгах %"] = round(float(g["needs_review"].astype(bool).mean() * 100), 1)
                row["Батлагдсан мөрийн 6 орон"] = round(acc(ok[col], ok["gold"], 6), 1) if len(ok) else None
                row["Зөв код топ 15-д %"] = round(float(g["in_top15"].mean() * 100), 1)
                row["Агентын алдаа %"] = round(float((g["decided_by"] != "agent").mean() * 100), 1)
                row["Сек/бараа"] = round(float(g["agent_seconds"].mean()), 1)
            out.append(row)
    res = pd.DataFrame(out)
    path = ROOT / "outputs" / (a.out if not a.limit else "agent_results_sample.csv")
    res.to_csv(path, index=False, encoding="utf-8-sig")
    pd.set_option("display.width", 220)
    print("\n" + res.to_string(index=False))
    print("\n->", path)


if __name__ == "__main__":
    main()
