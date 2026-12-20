"""The broker's open questions about an invoice, rewritten for the foreign supplier."""
import json

try:
    from .agent import _gemini_json
except ImportError:
    from agent import _gemini_json

LANGS = {"en": "English", "zh": "Simplified Chinese"}

PROMPT = """You help a customs broker write to a foreign supplier.
Each item has a product line from the supplier's invoice, the broker's question in Mongolian, and example answers.
Rewrite every question in {lang}: one short, polite question the supplier can answer about that product.
Mention the example answers when they help. Ask only what the Mongolian question asks; add no facts and no tariff codes.
Return only JSON: {{"questions": ["...", "..."]}} with exactly {n} strings, in the same order."""


def supplier_questions(items, lang, api_key, model, call=_gemini_json):
    """One question per item, in the same order. Raises ValueError when the reply does not match the items."""
    data = call(api_key, model, json.dumps(items, ensure_ascii=False),
                system_text=PROMPT.format(lang=LANGS[lang], n=len(items)), json_mode=True, timeout=40)
    found = data.get("questions") if isinstance(data, dict) else None
    if not isinstance(found, list) or len(found) != len(items) or not all(isinstance(q, str) and q.strip() for q in found):
        raise ValueError("reply does not match the items")
    return [" ".join(q.split()) for q in found]
