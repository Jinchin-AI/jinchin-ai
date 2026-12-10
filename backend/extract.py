"""Invoice line items from masked invoice text (PDF/OCR upload).

The browser reads the PDF or scan, hides prices, parties and contacts, and sends only
that masked text here. Gemini groups the text into product lines; nothing is classified yet.
"""
import re

try:
    from .agent import _gemini_json
except ImportError:
    from agent import _gemini_json

MAX_TEXT = 20000
MAX_ROWS = 200

SYSTEM = """You extract product line items from the text of a commercial invoice or packing list.
The text was read from a PDF or a scan (OCR), so columns may be misaligned and words may be split.
Private details were replaced by tags such as [ҮНЭ], [ДҮН], [НУУЦ МӨР], [УТАС], [ДАНС]; ignore them.

Rules:
1. One output row per physical product line. If a product's description continues on the next
   line(s) (e.g. "Stainless steel kitchen sink," then "single bowl, SUS 304"), join them into ONE row.
2. Skip headers, totals, subtotals, freight, insurance, discounts, bank and party details, notes.
3. description: the product name and its descriptive words exactly as written (keep the original
   language: English, Mongolian or Chinese). Fix obvious OCR splits like "stain less" -> "stainless".
   Do not translate, do not add words that are not in the text.
4. material: material, composition, grade or fabric if the invoice states it in a separate column or
   phrase (e.g. "SUS 304", "100% cotton", "ABS"); otherwise "". Do not repeat it if it is already
   the whole description.
5. hs_code: the HS / tariff code printed on that line, digits only (e.g. "732410"); otherwise "".
   Never guess a code.
6. If there are no product lines, return {"rows": []}.

Return only JSON: {"rows": [{"description": "...", "material": "...", "hs_code": "..."}]}"""


def _digits_in_text(text):
    """Invoice text with separators inside numbers removed: "7324.10" / "7324 10" -> "732410"."""
    return re.sub(r"(?<=\d)[.\s-](?=\d)", "", text)


def _clean_row(row, source_digits=None):
    if not isinstance(row, dict):
        return None
    desc = re.sub(r"\s+", " ", str(row.get("description") or "")).strip()
    # A row made only of tags or numbers is not a product.
    if not re.search(r"[A-Za-zЀ-ӿ一-鿿]{2,}", re.sub(r"\[[^\]]*\]", "", desc)):
        return None
    material = re.sub(r"\s+", " ", str(row.get("material") or "")).strip()
    digits = re.sub(r"\D", "", str(row.get("hs_code") or ""))
    # Keep the supplier's code only if it is really printed in the invoice: the LLM must not invent one.
    if source_digits is not None and digits not in source_digits:
        digits = ""
    return {
        "description": desc[:1000],
        "material": "" if material.lower() == desc.lower() else material[:200],
        "hs_code": digits[:10] if len(digits) >= 6 else "",
    }


def extract_rows(text, api_key, model, call=_gemini_json):
    """List of {description, material, hs_code} found in masked invoice text."""
    text = text.strip()[:MAX_TEXT]
    if not text:
        return []
    data = call(api_key, model, f"Invoice text:\n<<<\n{text}\n>>>", system_text=SYSTEM,
                json_mode=True, timeout=60)
    rows = data.get("rows", []) if isinstance(data, dict) else data
    if not isinstance(rows, list):
        return []
    source_digits = _digits_in_text(text)
    return [r for r in (_clean_row(x, source_digits) for x in rows) if r][:MAX_ROWS]
