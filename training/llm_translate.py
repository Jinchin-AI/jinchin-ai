"""Gemini ашиглан англи барааны тайлбаруудыг монгол гаалийн хэллэг рүү багцаар орчуулах.

Кэш ашигладаг тул тасарсан ч үргэлжлүүлнэ. NLLB-200-ийг орлох зориулалттай.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
RETRY_CODES = {429, 500, 502, 503, 504}
CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")

PROMPT = (
    "Translate each English customs product description into natural, accurate Mongolian "
    "as written on a Mongolian customs declaration (гаалийн мэдүүлэг). "
    "Preserve technical terms, materials, dimensions, percentages, and chemical/standard codes "
    "(e.g. ASTM A216, PVC, CAS, LED). Do not add numbering or explanations. "
    "Return ONLY a JSON array of Mongolian strings in the exact same order and exact same length.\n\n"
)


def load_api_key(env_path="backend/.env"):
    key = os.getenv("JINCHIN_LLM_API_KEY", "").strip()
    if key:
        return key
    p = Path(env_path)
    if p.exists():
        for line in p.read_text(encoding="utf-8-sig").splitlines():
            if line.strip().startswith("JINCHIN_LLM_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("JINCHIN_LLM_API_KEY олдсонгүй (env эсвэл backend/.env).")


def _translate_chunk(texts, *, api_key, model, thinking=None, timeout=60):
    body = {
        "contents": [{"role": "user", "parts": [{"text": PROMPT + json.dumps(texts, ensure_ascii=False)}]}],
        "generationConfig": {
            "temperature": 0.0,
            "responseMimeType": "application/json",
        },
    }
    if thinking is not None:
        body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": thinking}
    url = GEMINI_URL.format(model=model, key=api_key)
    payload = json.dumps(body).encode("utf-8")

    last_err = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(
                url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
            )
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read().decode("utf-8"))
            parts = data["candidates"][0]["content"]["parts"]
            raw = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.S)
            arr = json.loads(raw)
            if not isinstance(arr, list) or len(arr) != len(texts):
                raise ValueError(f"Expected {len(texts)} items, got {len(arr) if isinstance(arr, list) else type(arr)}")
            cleaned = [re.sub(r"\s+", " ", str(x)).strip() for x in arr]
            if any(not x for x in cleaned):
                raise ValueError("Empty translation returned in batch")
            return cleaned
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code not in RETRY_CODES or attempt == 3:
                raise
            time.sleep(2.5 * (attempt + 1))
        except Exception as e:
            last_err = e
            if attempt == 3:
                raise
            time.sleep(2.0 * (attempt + 1))
    raise last_err


def _translate_chunk_safe(texts, **kw):
    """Том багц урт эсвэл формат зөрвөл хоёр хувааж дахин оролдоно."""
    try:
        return _translate_chunk(texts, **kw)
    except Exception:
        if len(texts) <= 1:
            raise
        mid = len(texts) // 2
        return _translate_chunk_safe(texts[:mid], **kw) + _translate_chunk_safe(texts[mid:], **kw)


def translate_batch_cached(
    texts,
    cache_path,
    *,
    model="gemini-3.8-flash",
    batch_size=25,
    workers=6,
    thinking=0,
    api_key=None,
):
    """Давхардаагүй тайлбаруудыг JSONL кэштэйгээр орчуулж, ижил дарааллаар буцаана."""
    api_key = api_key or load_api_key()
    cache_path = Path(cache_path)
    cache_path.parent.mkdir(parents=True, exist_ok=True)

    done = {}
    if cache_path.exists():
        for line in cache_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            if r.get("en") and r.get("mn"):
                done[r["en"]] = r["mn"]

    uniq = list(dict.fromkeys(str(t) for t in texts))
    todo = [t for t in uniq if t not in done]
    if not todo:
        print(f"  [cache] {len(uniq):,} мөр бүгд бэлэн: {cache_path}")
        return [done[str(t)] for t in texts]

    chunks = [todo[i:i + batch_size] for i in range(0, len(todo), batch_size)]
    print(f"  [translate] model={model} | шинээр {len(todo):,}/{len(uniq):,} мөр ({len(chunks)} багц, workers={workers})", flush=True)
    lock = threading.Lock()
    t0 = time.time()
    completed = [0]

    def run_one(chunk):
        out = _translate_chunk_safe(chunk, api_key=api_key, model=model, thinking=thinking)
        with lock:
            with open(cache_path, "a", encoding="utf-8") as f:
                for en, mn in zip(chunk, out):
                    done[en] = mn
                    f.write(json.dumps({"en": en, "mn": mn, "model": model}, ensure_ascii=False) + "\n")
            completed[0] += len(chunk)
            if completed[0] % (batch_size * 5) < batch_size or completed[0] == len(todo):
                print(f"    {completed[0]:,}/{len(todo):,} ({(time.time() - t0):.0f}с)", flush=True)

    with ThreadPoolExecutor(workers) as ex:
        list(ex.map(run_one, chunks))

    bad = sum(1 for t in uniq if not CYRILLIC_RE.search(done[t]))
    if bad:
        print(f"  [warn] Кириллгүй {bad} орчуулга илэрлээ (химийн томьёо/брэнд байж болно)")
    return [done[str(t)] for t in texts]
