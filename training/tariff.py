"""gaali.mn-ийн татварын хувь хэмжээ ба гаалийн ханшийг татаж frontend/src/lib/tariff.json болгоно.

Мөн outputs/gaali_btkus_meta.json доторх татварын жагсаалтыг энэ хүснэгттэй тулгаж засна.

Эх сурвалж (нийтэд нээлттэй API, нэвтрэхгүй):
    /tariff    - код бүрийн гааль, НӨАТ, онцгой, түлшний татвар, хөнгөлөлттэй тариф
    /exchange  - тухайн өдрийн гаалийн ханш

Ажиллуулах: python -m training.tariff
"""
import datetime as dt
import http.client
import json
import time
import urllib.parse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .gaali import _fetch_json

ROOT = Path(__file__).resolve().parents[1]
META = ROOT / "outputs" / "gaali_btkus_meta.json"
OUT = ROOT / "frontend" / "src" / "lib" / "tariff.json"
API = "https://www.gaali.mn/shared-api/api"

# gaali.mn's tax type -> short name used by the site. Percent of the customs value, or MNT per declaration unit.
PERCENT = {"FAVORITE_DUTY": "mfn", "IMPORT_VAT": "vat", "PREFERENTIAL_TAX": "jp", "EURASIA": "eaeu", "APTA": "apta"}
PER_UNIT = {"IMPORT_EXCISE_DUTY": "excise", "IMPORT_FORMULA_TAX": "fuel"}
ORDER = ["mfn", "vat", "excise", "fuel", "jp", "eaeu", "apta"]
CURRENCIES = ["USD", "CNY", "EUR", "RUB", "JPY", "KRW", "GBP", "KZT", "TRY", "CHF", "HKD", "SGD", "AUD", "CAD", "INR", "PLN", "MNT"]
OPEN_ENDED = "2090"  # gaali.mn writes "no end date" as 2099 or 2999


def _get(url, timeout):
    """The pages are several MB and the connection sometimes drops, so try three times."""
    for attempt in range(3):
        try:
            return _fetch_json(url, timeout)["data"]
        except (OSError, http.client.HTTPException):
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def fetch_rates(day):
    """Every import rate gaali.mn applies on one day. One big page: its paging repeats and skips rows."""
    q = urllib.parse.urlencode({"countryCode": "", "date": day, "hsCode": "", "importExportType": "IMPORT", "pageSize": 60000})
    data = _get(f"{API}/tariff?{q}", timeout=90)
    if len(data["list"]) != data["pagination"]["total"]:
        raise ValueError(f"{day}: {len(data['list'])} of {data['pagination']['total']} rows")
    return data["list"]


def fetch_fx(day):
    data = _get(f"{API}/exchange?date={day}&currCode=", timeout=30)
    return {c: data[c] for c in CURRENCIES if data.get(c)}


def months_ahead(today, n=12):
    """The 15th of each coming month: a query only returns the seasonal rates of its own month."""
    out = []
    for k in range(1, n):
        y, m = divmod(today.month - 1 + k, 12)
        out.append(dt.date(today.year + y, m + 1, 15).isoformat())
    return out


def simplify(row):
    """(kind, value, start, end, months). Fails on anything the site would calculate wrongly."""
    tax, form, value = row["taxType"], row["tariffType"], row["taxValue"]
    if tax in PERCENT:
        kind = PERCENT[tax]
        if form not in ("A", None) or not 0 <= value <= 100 or (kind == "jp") != (row["countryCode"] == "JP"):
            raise ValueError(f"Unexpected percent rate: {row}")
    elif tax in PER_UNIT:
        kind = PER_UNIT[tax]
        if form != "B" or (value and row["currencyCode"] != "MNT"):
            raise ValueError(f"Unexpected per-unit rate: {row}")
    else:
        raise ValueError(f"Unknown tax: {row}")
    months = (row["startMonth"], row["endMonth"])
    return kind, round(value, 4), row["startDate"], row["endDate"], None if months in ((1, 12), (0, 0)) else months


def rates_of(rows, today):
    """Compact rates of one code, the latest decision first. A tax with only expired rows keeps its last one."""
    by_kind = defaultdict(set)
    for r in rows:
        by_kind[r[0]].add(r)
    out = []
    for kind in ORDER:
        found = sorted(by_kind.get(kind, ()), key=lambda r: r[3])  # same start: the one that ends first is the special one
        found.sort(key=lambda r: r[2], reverse=True)
        if kind in PER_UNIT.values() and not any(r[1] for r in found):
            continue  # listed with a zero rate: no such tax
        keep = [r for r in found if r[3] >= today] or found[:1]
        seen = set()
        for _, value, start, end, months in keep:
            value = int(value) if value == int(value) else value
            rate = [kind, value, start if start > today else 0, end if end < OPEN_ENDED else 0, *(months or ())]
            while rate[-1] == 0 and len(rate) > 2:
                rate.pop()
            if tuple(rate) not in seen:
                seen.add(tuple(rate))
                out.append(rate)
    return out


def build(today=None):
    today = today or dt.date.today()
    codes = {n["code"] for m in json.loads(META.read_text(encoding="utf-8")).values() for n in m["nat"] if len(n["code"]) == 8}
    days = [today.isoformat(), *months_ahead(today)]
    with ThreadPoolExecutor(4) as ex:
        pages = list(ex.map(fetch_rates, days))
    by_code = defaultdict(list)
    for page in pages:
        for row in page:
            if row["hsCode"] in codes:
                by_code[row["hsCode"]].append(simplify(row))

    groups = defaultdict(list)  # codes that share exactly the same rates
    for code in sorted(by_code):
        groups[json.dumps(rates_of(by_code[code], today.isoformat()))].append(code)
    return {
        "date": today.isoformat(),
        "fx": fetch_fx(today.isoformat()),
        "groups": [[json.loads(k), "".join(v)] for k, v in sorted(groups.items(), key=lambda x: -len(x[1]))],
    }, codes


def correct_tax_types(data):
    """gaali.mn's code list names an excise for hundreds of codes that have none. Keep per-unit taxes only where there is a rate."""
    kinds = {c[i:i + 8]: {r[0] for r in rates} for rates, c in data["groups"] for i in range(0, len(c), 8)}
    meta = json.loads(META.read_text(encoding="utf-8"))
    changed = 0
    for n in (n for m in meta.values() for n in m["nat"] if len(n["code"]) == 8):
        has = kinds.get(n["code"], set())
        types = [t for t in n["tax_types"] if t not in PER_UNIT] + [t for t, kind in PER_UNIT.items() if kind in has]
        if set(types) != set(n["tax_types"]):
            n["tax_types"] = types
            changed += 1
    if changed:
        META.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return changed


def main():
    data, codes = build()
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    found = sum(len(c) // 8 for _, c in data["groups"])
    kinds = Counter(k for rates, c in data["groups"] for k in {r[0] for r in rates} for _ in range(len(c) // 8))
    print(f"{OUT.relative_to(ROOT)}: {data['date']}, {found}/{len(codes)} code, {len(data['groups'])} group, {OUT.stat().st_size // 1024} KB")
    print("codes per tax:", dict(kinds))
    print(f"{META.relative_to(ROOT)}: {correct_tax_types(data)} code-ийн татварын жагсаалт засав")


if __name__ == "__main__":
    main()
