"""Жинчин AI backend: БТКУС код хайх API.

Ажиллуулах (repo-ийн үндсэн хавтаснаас):
    .venv\\Scripts\\python -m uvicorn backend.app:app --port 8000
Дараа нь:
    http://localhost:8000        туршилтын хуудас
    http://localhost:8000/docs   API-ийн баримт (Swagger), эндээс шууд туршиж болно

Тохиргоо (backend/.env эсвэл орчны хувьсагч, жишээ: backend/.env.example):
    JINCHIN_MODEL     fine-tuned загварын хавтас эсвэл Hugging Face Hub нэр (default: ./e5_jinchin_ft)
    JINCHIN_PASSAGES  кодын текст (default: ./outputs/hs6_passages.csv)
    JINCHIN_EMB       кодын бэлэн embedding (default: ./outputs/e5_ft_passages.npy)
    JINCHIN_CORS      зөвшөөрөх frontend хаяг, таслалаар (default: *; сервер дээр байршуулахдаа frontend-ийн хаягаар хязгаарлана)

Нууцлал: барааны тайлбарыг log-д бичихгүй, хадгалахгүй. Хайлт энэ сервер дээр явагдана.
"""
import json
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

try:
    from .jinchin_search import Searcher
except ImportError:
    from jinchin_search import Searcher

ROOT = Path(__file__).resolve().parents[1]
try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass
DEFAULT_MODEL = str(ROOT / "e5_jinchin_ft")
MODEL = os.getenv("JINCHIN_MODEL", DEFAULT_MODEL)
PASSAGES = os.getenv("JINCHIN_PASSAGES", str(ROOT / "outputs" / "hs6_passages.csv"))
EMB = os.getenv("JINCHIN_EMB", str(ROOT / "outputs" / "e5_ft_passages.npy"))
CONFIG = ROOT / "outputs" / "search_config.json"
MAX_ITEMS, MAX_CHARS = 200, 1000

state = {}


@asynccontextmanager
async def lifespan(app):
    if MODEL == DEFAULT_MODEL and not Path(MODEL).exists():
        raise RuntimeError(f"Загвар олдсонгүй: {MODEL}. README-ийн 'Загвар' хэсгийг үзнэ үү "
                           "(e5_jinchin_ft хавтсыг repo-ийн үндсэн хавтсанд хуулах эсвэл JINCHIN_MODEL тохируулах).")
    cfg = json.loads(CONFIG.read_text(encoding="utf-8")) if CONFIG.exists() else {}
    t = time.time()
    state["searcher"] = Searcher(MODEL, PASSAGES, EMB, hybrid=cfg.get("hybrid", False))
    state["info"] = {"model": Path(MODEL).name, "method": cfg.get("method", "e5 fine-tuned"),
                     "codes": len(state["searcher"].codes), "load_seconds": round(time.time() - t, 1)}
    yield
    state.clear()


app = FastAPI(title="Жинчин AI", version="0.1.0", lifespan=lifespan,
              description="Барааны тайлбараас БТКУС-ын 6 оронтой код санал болгох API.")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("JINCHIN_CORS", "*").split(","),
                   allow_methods=["GET", "POST"], allow_headers=["*"])


class Items(BaseModel):
    items: list[str] = Field(..., min_length=1, max_length=MAX_ITEMS,
                             description="Нэхэмжлэхийн мөр бүрийн барааны тайлбар (англи эсвэл монгол)",
                             examples=[["men's knitted cotton t-shirt", "Ухаалаг гар утас"]])
    k: int = Field(15, ge=1, le=50, description="Мөр бүрт буцаах нэр дэвшигч кодын тоо")


def _clean(items):
    texts = [t.strip()[:MAX_CHARS] for t in items]
    empty = [i for i, t in enumerate(texts) if not t]
    if empty:
        raise HTTPException(422, f"Хоосон тайлбар: мөр {empty}")
    return texts


def choose(description, candidates):
    """Нэр дэвшигчдээс эцсийн кодыг сонгоно.

    Энэ хувилбар: хайлтын 1-р кодыг буцааж, мөр бүрийг зуучлагч шалгахаар тэмдэглэнэ.
    LLM агент холбох цэг: 15 нэр дэвшигчийг GIR дүрмийн хамт өгч, зөвхөн тэднээс сонгуулна.
    Буцаах: code, code_text, reason, gir_rule, confidence (0-1); confidence < 0.70 бол needs_review.
    LLM-д зөвхөн барааны тайлбарыг илгээнэ (компанийн нэр, үнэ, хүний мэдээлэл биш).
    """
    top = candidates[0]
    return {"code": top["hs6"], "code_text": top["text"],
            "reason": "Хайлтын хамгийн ойр код. Зуучлагч шалгана.",
            "gir_rule": None, "confidence": None, "needs_review": True, "decided_by": "retrieval"}


@app.get("/health")
def health():
    return {"status": "ok", **state.get("info", {})}


@app.post("/search")
def search(req: Items):
    """Мөр бүрт хамгийн ойр k кодыг буцаана (агентгүй, цэвэр хайлт)."""
    texts = _clean(req.items)
    t = time.perf_counter()
    res = state["searcher"].search_batch(texts, k=req.k)
    return {"ms": round((time.perf_counter() - t) * 1000),
            "results": [{"description": d, "candidates": c} for d, c in zip(texts, res)]}


@app.post("/classify")
def classify(req: Items):
    """Мөр бүрт эцсийн код + үндэслэл + итгэл + 15 нэр дэвшигч (агентын гэрээ)."""
    texts = _clean(req.items)
    t = time.perf_counter()
    res = state["searcher"].search_batch(texts, k=req.k)
    rows = [{"description": d, **choose(d, c), "candidates": c} for d, c in zip(texts, res)]
    return {"ms": round((time.perf_counter() - t) * 1000), "results": rows}


@app.get("/", include_in_schema=False)
def page():
    return FileResponse(Path(__file__).parent / "static" / "index.html")
