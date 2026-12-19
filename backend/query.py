"""Search query of a product line: packing, quantity and net weight out, the goods themselves in.

Only the vector search gets this text. The LLM always sees the full description.
"""
import re

_N = r"\d+(?:[.,]\d+)?"
_WEIGHT = r"(?:kgs?|g|gr|grams?|lbs?|oz|tons?|tonnes?|mt|ml|cl|l|ltrs?|lit(?:er|re)s?|кг|гр?|тонн|тн|мл|л|литр(?:ийн)?)"
_COUNT = r"(?:pcs?|pieces?|pairs?|units?|sets?|ea|nos?|шт|ширхэг|ш|хос)"
_PACK = (
    r"(?:cartons?|ctns?|box(?:es)?|cases?|pack(?:s|ets?|ages?)?|pk|bags?|sacks?|pallets?|crates?|trays?|bales?|rolls?|drums?|barrels?|bottles?|"
    r"jars?|cans?|tins?|tubes?|pouch(?:es)?|polybags?|blisters?|bundles?|sachets?|tetra ?packs?|"
    r"уут(?:тай|лагдсан)?|шуудай(?:тай)?|хайрцаг(?:тай)?|лааз(?:тай)?|шилтэй|савлагаа(?:тай)?|боодол(?:той)?)"
)
_START, _END = r"(?<![\w.,/-])", r"(?![\w/])"
_AMOUNT = rf"{_N}\s*(?:{_WEIGHT}|{_COUNT}|{_PACK})"

_RULES = [re.compile(_START + p + _END, re.I) for p in (
    rf"{_N}\s*[x×*х]\s*{_AMOUNT}(?:\s*{_PACK})?",  # 24 x 330ml
    rf"{_AMOUNT}\s*[x×*х]\s*{_N}(?:\s*(?:{_COUNT}|{_PACK}|{_WEIGHT}))?",  # 1L x 12 tetra pack
    rf"{_AMOUNT}\s*(?:/|per|in a|in|a)\s*{_PACK}",  # 12 jars per carton, 10kg/ctn
    rf"{_N}\s*{_WEIGHT}\s*[-/]?\s*{_PACK}",  # 18 kg carton, 50 кг уут
    rf"(?:net|gross|цэвэр|бохир)\s+(?:weight|wt\.?|жин)\s*:?\s*{_N}\s*{_WEIGHT}",
    rf"(?:n\.?w\.?|g\.?w\.?|qty\.?|quantity|тоо)\s*:?\s*{_N}\s*(?:{_WEIGHT}|{_COUNT})?",
    r"(?:size|размер|хэмжээ)\s*:?\s+(?:\d{1,3}|xs|s|m|l|xl|xxl)(?:\s*[-–/]\s*(?:\d{1,3}|xs|s|m|l|xl|xxl))*",  # size 42, size M-XL
    rf"{_N}\s*(?:gb|tb|mb|гб|тб)",
    rf"{_N}\s*(?:{_COUNT}|{_PACK})",
    rf"(?:packed|packaged|supplied|shipped)\s+in\s+(?:[^\W\d]+\s+){{0,2}}{_PACK}",
    rf"{_PACK}\s+of\s+{_N}",
    rf"in\s+(?:bulk(?=\s*(?:[,;)]|$))|retail\s+packing|(?:[^\W\d]+\s+)?(?:cartons?|ctns?|polybags?|pallets?|crates?))",
)]
# A package word alone between commas: "apples, carton".
_ALONE = re.compile(rf"(?:,\s*)(?:{_PACK}|bulk|задгай)\s*(?=,|$)", re.I)


def clean_query(text):
    """The text to search with. Unchanged when there is nothing to remove, or nothing else would be left."""
    s = text
    for rule in _RULES:
        s = rule.sub(" ", s)
    s = _ALONE.sub("", s)
    if s == text:
        return text
    s = re.sub(r"\(\s*[,;/-]*\s*\)", " ", s)
    s = re.sub(r"\s+([,;.)])", r"\1", re.sub(r"\s+", " ", s))
    s = re.sub(r"(?:[,;]\s*){2,}", ", ", s).strip(" ,;/-")
    return s if re.search(r"[^\W\d_]{3,}", s) else text
