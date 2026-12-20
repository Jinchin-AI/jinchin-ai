"""Жинчин AI FastAPI backend."""
import hmac
import json
import os
import re
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

try:
    from .agent import PROMPT_VERSION, TARIFF_EDITION, GIRAgent
    from .extract import MAX_TEXT, extract_rows
    from .jinchin_search import Searcher
    from .query import clean_query
    from .supplier import supplier_questions
    from .supplier_reply import read_reply
except ImportError:
    from agent import PROMPT_VERSION, TARIFF_EDITION, GIRAgent
    from extract import MAX_TEXT, extract_rows
    from jinchin_search import Searcher
    from query import clean_query
    from supplier import supplier_questions
    from supplier_reply import read_reply

ROOT = Path(__file__).resolve().parents[1]
try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

DEFAULT_MODEL = str(
    next(
        (ROOT / d for d in ("e5_jinchin_ft_v3", "e5_jinchin_ft_v2", "e5_jinchin_ft") if (ROOT / d).exists()),
        ROOT / "e5_jinchin_ft_v3",
    )
)
MODEL = os.getenv("JINCHIN_MODEL", DEFAULT_MODEL)
_mname = Path(MODEL).name
_emb_tag = "v3" if "v3" in _mname else ("v2" if "v2" in _mname else "")
PASSAGES = os.getenv("JINCHIN_PASSAGES", str(ROOT / "outputs" / "hs6_passages.csv"))
EMB = os.getenv("JINCHIN_EMB", str(ROOT / "outputs" / (
    f"e5_ft_{_emb_tag}_passages_en.npy" if _emb_tag else "e5_ft_passages.npy"
)))
EMB_MN = os.getenv("JINCHIN_EMB_MN", str(ROOT / "outputs" / (
    f"e5_ft_{_emb_tag}_passages_mn.npy" if _emb_tag else "e5_ft_v2_passages_mn.npy"
)))
GAALI_META = os.getenv("JINCHIN_GAALI_META", str(ROOT / "outputs" / "gaali_btkus_meta.json"))
CHAPTER_NOTES = os.getenv("JINCHIN_CHAPTER_NOTES", str(ROOT / "outputs" / "gaali_chapter_notes.json"))
CONFIG = ROOT / "outputs" / "search_config.json"
MAX_ITEMS, MAX_CHARS = 200, 1000

# Shared secret between the Vercel route handler and this server. Unset = open (local dev).
API_KEY = os.getenv("JINCHIN_API_KEY", "")
# Work allowed per client IP: classify/search count one unit per line, extract counts 20.
RATE_PER_MIN = int(os.getenv("JINCHIN_RATE_PER_MIN", "300"))
RATE_PER_HOUR = int(os.getenv("JINCHIN_RATE_PER_HOUR", "3000"))

state = {}


def load_model():
    if "searcher" in state:
        return
    if MODEL == DEFAULT_MODEL and not Path(MODEL).exists():
        raise RuntimeError(f"Загвар олдсонгүй: {MODEL}")
    cfg = json.loads(CONFIG.read_text(encoding="utf-8")) if CONFIG.exists() else {}
    t = time.time()
    emb_mn = EMB_MN if (EMB_MN and Path(EMB_MN).exists()) else None
    meta = GAALI_META if (GAALI_META and Path(GAALI_META).exists()) else None
    state["searcher"] = Searcher(
        MODEL, PASSAGES, EMB, hybrid=cfg.get("hybrid", False), emb_mn_npy=emb_mn, gaali_meta_json=meta
    )
    state["notes"] = (
        json.loads(Path(CHAPTER_NOTES).read_text(encoding="utf-8"))
        if CHAPTER_NOTES and Path(CHAPTER_NOTES).exists()
        else {}
    )
    state["agent"] = GIRAgent(state["searcher"], state["notes"])
    state["info"] = {
        "model": Path(MODEL).name,
        "method": cfg.get("method", "e5 fine-tuned"),
        "agent": state["agent"].model if state["agent"].enabled else None,
        "codes": len(state["searcher"].codes),
        "gaali_meta": bool(state["searcher"].meta),
        "load_seconds": round(time.time() - t, 1),
        "prompt_version": PROMPT_VERSION,
        "tariff_edition": TARIFF_EDITION,
    }


@asynccontextmanager
async def lifespan(app):
    load_model()
    yield
    state.clear()


app = FastAPI(title="Жинчин AI", version="0.2.0", lifespan=lifespan,
              description="Барааны нэр, тайлбараар БТКУС-ын 6/8 оронтой код санал болгох API.")


class RateLimiter:
    """Sliding windows of work units per client, in this container's memory."""

    def __init__(self, per_min, per_hour):
        self.limits = ((60, per_min), (3600, per_hour))
        self.hits = defaultdict(deque)  # client -> deque[(time, units)]
        self.lock = threading.Lock()

    def take(self, client, units, now=None):
        now = time.time() if now is None else now
        with self.lock:
            q = self.hits[client]
            while q and q[0][0] < now - 3600:
                q.popleft()
            for window, limit in self.limits:
                used = sum(u for t, u in q if t >= now - window)
                if limit and used + units > limit:
                    return window
            q.append((now, units))
            if len(self.hits) > 10000:  # forget idle clients
                for c in [c for c, d in self.hits.items() if not d]:
                    del self.hits[c]
            return None


limiter = RateLimiter(RATE_PER_MIN, RATE_PER_HOUR)


def _units(path, body):
    if path in ("/classify", "/search", "/codes", "/supplier-questions", "/supplier-reply"):
        try:
            data = json.loads(body or b"{}")
            return max(1, len(data.get("items") or data.get("codes") or []))
        except (ValueError, AttributeError, TypeError):
            return 1
    if path == "/extract":
        return 20
    return 0


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)
    trusted = False
    if API_KEY:
        trusted = hmac.compare_digest(request.headers.get("x-jinchin-key", ""), API_KEY)
        if not trusted:
            return JSONResponse({"detail": "Хандах эрхгүй."}, status_code=401)
    # Behind the Vercel route handler every request comes from Vercel; it forwards the visitor's IP.
    fwd = request.headers.get("x-jinchin-client-ip") if trusted else None
    client = fwd or (request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                     or (request.client.host if request.client else "unknown"))
    if request.method == "POST":
        units = _units(request.url.path, await request.body())
        window = limiter.take(client, units) if units else None
        if window:
            wait = "1 минут" if window == 60 else "1 цаг"
            return JSONResponse({"detail": f"Хэт олон удаа хандсан байна. {wait} хүлээгээд дахин оролдоно уу."},
                                status_code=429, headers={"Retry-After": str(window)})
    return await call_next(request)


# Added after guard, so it runs first and answers browsers' preflight requests.
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("JINCHIN_CORS", "*").split(","),
                   allow_methods=["GET", "POST"], allow_headers=["*"])


class Items(BaseModel):
    items: list[str] = Field(..., min_length=1, max_length=MAX_ITEMS)
    k: int = Field(15, ge=1, le=50)


def _clean(items):
    texts = [t.strip()[:MAX_CHARS] for t in items]
    empty = [i for i, t in enumerate(texts) if not t]
    if empty:
        raise HTTPException(422, f"Барааны нэр хоосон байна. Мөр: {empty}")
    return texts


def _search(texts, k):
    """The closest codes for each line, searched without its packing and quantities."""
    return state["searcher"].search_batch([clean_query(t) for t in texts], k=k)


def choose(description, candidates):
    top = candidates[0]
    out = {
        "code": top["hs6"],
        "code_text": top["text"],
        "reason": "Хайлтаар олдсон хамгийн ойр код. Зуучлагч шалгана.",
        "gir_rule": None,
        "confidence": None,
        "needs_review": True,
        "decided_by": "retrieval",
        "model": None,
        "prompt_version": PROMPT_VERSION,
        "tariff_edition": TARIFF_EDITION,
    }
    if "text_mn" in top:
        out["code_text_mn"] = top["text_mn"]
    if "nat_codes" in top:
        out["nat_codes"] = top["nat_codes"]
    return out


@app.get("/health")
def health():
    return {"status": "ok", **state.get("info", {})}


@app.get("/chapter-notes/{chapter}")
def chapter_notes(chapter: str):
    ch = chapter.strip().zfill(2)[:2]
    note = state.get("notes", {}).get(ch)
    if note is None:
        raise HTTPException(404, f"{ch}-р бүлгийн тайлбар олдсонгүй")
    return {"chapter": ch, "note_mn": note}


@app.post("/search")
def search(req: Items):
    texts = _clean(req.items)
    t = time.perf_counter()
    res = _search(texts, req.k)
    return {"ms": round((time.perf_counter() - t) * 1000),
            "results": [{"description": d, "candidates": c} for d, c in zip(texts, res)]}


class Codes(BaseModel):
    codes: list[str] = Field(..., min_length=1, max_length=MAX_ITEMS)


@app.post("/codes")
def codes(req: Codes):
    """Text and 8-digit codes for given 6-digit codes (e.g. the supplier's own)."""
    found = (state["searcher"].info(re.sub(r"\D", "", c)[:6]) for c in req.codes)
    return {"results": [f for f in found if f]}


@app.post("/classify")
def classify(req: Items):
    texts = _clean(req.items)
    t = time.perf_counter()
    res = _search(texts, req.k)
    agent = state.get("agent")
    if agent and agent.enabled:
        decided = agent.classify_batch(texts, res, k=req.k)
        rows = [{"description": d, **r} for d, r in zip(texts, decided)]
    else:
        rows = [{"description": d, **choose(d, c), "candidates": c} for d, c in zip(texts, res)]
    return {"ms": round((time.perf_counter() - t) * 1000), "results": rows}


class ExtractReq(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_TEXT)


@app.post("/extract")
def extract(req: ExtractReq):
    """Invoice line items from masked PDF/OCR text. The browser masks prices and parties first."""
    agent = state.get("agent")
    if not (agent and agent.enabled):
        raise HTTPException(503, "AI тохируулаагүй тул PDF-ээс барааны мөр ялгах боломжгүй.")
    t = time.perf_counter()
    try:
        rows = extract_rows(req.text, agent.api_key, agent.model)
    except Exception as e:  # Gemini quota, timeout, bad JSON
        raise HTTPException(502, f"Барааны мөр ялгаж чадсангүй: {type(e).__name__}")
    return {"ms": round((time.perf_counter() - t) * 1000), "rows": rows}


class OpenQuestion(BaseModel):
    product: str = Field(..., min_length=1, max_length=MAX_CHARS)
    question: str = Field(..., min_length=1, max_length=MAX_CHARS)
    answers: list[str] = Field(default=[], max_length=10)


class SupplierReq(BaseModel):
    items: list[OpenQuestion] = Field(..., min_length=1, max_length=50)
    lang: Literal["en", "zh"] = "en"


@app.post("/supplier-questions")
def ask_supplier(req: SupplierReq):
    """The open questions in the supplier's language. Gets product lines and questions only, never prices or names."""
    agent = state.get("agent")
    if not (agent and agent.enabled):
        raise HTTPException(503, "AI тохируулаагүй байна.")
    t = time.perf_counter()
    try:
        questions = supplier_questions([i.model_dump() for i in req.items], req.lang, agent.api_key, agent.model)
    except Exception as e:  # Gemini quota, timeout, bad JSON
        raise HTTPException(502, f"Асуултыг орчуулж чадсангүй: {type(e).__name__}")
    return {"ms": round((time.perf_counter() - t) * 1000), "questions": questions}


class SentQuestion(OpenQuestion):
    n: int = Field(..., ge=1, le=1000)
    line: int = Field(..., ge=1, le=100000)


class ReplyReq(BaseModel):
    items: list[SentQuestion] = Field(..., min_length=1, max_length=50)
    reply: str = Field(..., min_length=1, max_length=MAX_TEXT)


@app.post("/supplier-reply")
def supplier_reply(req: ReplyReq):
    """What the supplier's reply answers. The browser takes out names, contacts and prices first."""
    agent = state.get("agent")
    if not (agent and agent.enabled):
        raise HTTPException(503, "AI тохируулаагүй байна.")
    t = time.perf_counter()
    try:
        answers = read_reply([i.model_dump() for i in req.items], req.reply, agent.api_key, agent.model)
    except Exception as e:  # Gemini quota, timeout, bad JSON
        raise HTTPException(502, f"Хариуг уншиж чадсангүй: {type(e).__name__}")
    return {"ms": round((time.perf_counter() - t) * 1000), "answers": answers}


@app.get("/", include_in_schema=False)
def page():
    return FileResponse(Path(__file__).parent / "static" / "index.html")
