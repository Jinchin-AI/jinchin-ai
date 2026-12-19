"""Монгол Улсын Гаалийн ерөнхий газрын (gaali.mn) албан ёсны БТКУС 2022 өгөгдөл татах, цэвэрлэх.

Эх сурвалж (нийтэд нээлттэй API):
    1. https://www.gaali.mn/shared-api/api/hs/select
       - 96 бүлэг (албан ёсны монгол бүлгийн тайлбар/notes-тэй)
       - 1,225 зүйл (4 орон), 1,305 дэд зүйл, 6,484 үндэсний 8 оронтой код (MN/EN/RU + татвар/зөвшөөрөл)
    2. https://www.gaali.mn/api/hsclassification
       - Гаалийн байгууллагын барааны ангиллын бодит монгол жишээнүүд (~842 мөр)
"""
import html as html_lib
import json
import re
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HS_SELECT_URL = "https://www.gaali.mn/shared-api/api/hs/select"
HS_CLASS_URL = "https://www.gaali.mn/api/hsclassification?page={page}&size={size}"
GENERIC_MN = {"бусад", "бусад:", "бусад.", "-", "бусад нь"}


def _fetch_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


OLD_LETTERS = str.maketrans("ЄєЇї", "ӨөҮү")  # хуучин монгол фонтын үсэг


def _clean_text(s):
    if not s:
        return ""
    s = re.sub(r"^\s*[-–—•]+\s*", "", str(s).translate(OLD_LETTERS))
    s = re.sub(r"\s+", " ", s).strip()
    return s.rstrip(":")


def _clean_html(s):
    if not s:
        return ""
    s = re.sub(r"<br\s*/?>", "\n", str(s), flags=re.I)
    s = re.sub(r"</p\s*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html_lib.unescape(s).replace("\xa0", " ")
    lines = [re.sub(r"\s+", " ", line).strip() for line in s.splitlines()]
    return "\n".join(l for l in lines if l)


def fetch_gaali_raw(cache_dir=None):
    """gaali.mn-ийн БТКУС бүтэн жагсаалт ба ангиллын жишээнүүдийг татна (cache байвал ашиглана)."""
    hs_path = Path(cache_dir) / "gaali_hs_raw.json" if cache_dir else None
    cls_path = Path(cache_dir) / "gaali_classifications_raw.json" if cache_dir else None

    if hs_path and hs_path.exists():
        hs_data = json.loads(hs_path.read_text(encoding="utf-8"))
        hs_records = hs_data["data"] if isinstance(hs_data, dict) else hs_data
    else:
        hs_data = _fetch_json(HS_SELECT_URL, timeout=45)
        if hs_path:
            hs_path.parent.mkdir(parents=True, exist_ok=True)
            hs_path.write_text(json.dumps(hs_data, ensure_ascii=False), encoding="utf-8")
        hs_records = hs_data["data"]

    if cls_path and cls_path.exists():
        cls_records = json.loads(cls_path.read_text(encoding="utf-8"))
    else:
        cls_records, page, size = [], 0, 100
        while True:
            d = _fetch_json(HS_CLASS_URL.format(page=page, size=size), timeout=30)["data"]
            batch = d.get("list", [])
            if not batch:
                break
            cls_records.extend(batch)
            if len(cls_records) >= d.get("totalElements", 0):
                break
            page += 1
        if cls_path:
            cls_path.parent.mkdir(parents=True, exist_ok=True)
            cls_path.write_text(json.dumps(cls_records, ensure_ascii=False), encoding="utf-8")

    return hs_records, cls_records


def build_gaali_catalog(hs_records, wco_df):
    """gaali.mn бичлэгүүдийг 6 оронтой кодтой холбож, монгол зам + 8 оронтой үндэсний код + бүлгийн тайлбар үүсгэнэ."""
    chapters, headings, subs, nats_by_hs6 = {}, {}, {}, defaultdict(list)
    chapter_notes = {}

    for rec in hs_records:
        lvl = rec.get("hsLevel")
        code = str(rec.get("code") or "").strip()
        desc = rec.get("description") or {}
        mn = _clean_text(desc.get("mn"))
        en = _clean_text(desc.get("en"))
        if lvl == "CHAPTER" and len(code) == 2:
            chapters[code] = mn
            note = _clean_html((rec.get("hsDescription") or {}).get("mn"))
            if note:
                chapter_notes[code] = note
        elif lvl == "HEADING" and len(code) == 4:
            headings[code] = mn
        elif lvl == "SUBHEADING" and len(code) in (5, 6):
            subs[code] = mn
        elif lvl == "NAT" and len(code) >= 6:
            hs6 = code[:6]
            taxes = list(dict.fromkeys(rec.get("taxTypes") or []))
            nats_by_hs6[hs6].append({
                "code": code,
                "mn": mn,
                "en": en,
                "tax_types": taxes,
                "pref_countries": rec.get("preferentialTariffCountryList") or [],
                "lab_required": bool(rec.get("labRequired")),
                "gs_required": bool(rec.get("gsRequired")),
                "gs_license": bool(rec.get("gsLicense")),
                "measure": rec.get("measureCode") or None,
                "gaali_id": rec.get("id") or None,
            })

    rows = []
    meta = {}
    for hs6, text_en in zip(wco_df["hs6"].tolist(), wco_df["text"].tolist()):
        ch = chapters.get(hs6[:2], "")
        hd = headings.get(hs6[:4], "")
        sub5 = subs.get(hs6[:5], "")
        sub6 = subs.get(hs6, "")
        nats = sorted(nats_by_hs6.get(hs6, []), key=lambda x: x["code"])

        # 6 оронтой түвшний монгол нэр: хэрэв sub6 байвал түүнийг, үгүй бол NAT-уудын өвөрмөц нэрсийг нэгтгэнэ
        leaf_mn = sub6
        if not leaf_mn and nats:
            uniq = list(dict.fromkeys(n["mn"] for n in nats if n["mn"]))
            leaf_mn = "; ".join(uniq[:3])
        parts = []
        for p in (ch, hd, sub5, leaf_mn):
            if p and (not parts or p.lower() != parts[-1].lower()):
                parts.append(p)
        text_mn = " > ".join(parts)
        bilingual = f"{text_mn} | {text_en}" if text_mn else text_en
        rows.append({"hs6": hs6, "text": text_en, "text_mn": text_mn, "text_bilingual": bilingual})
        if text_mn or nats:
            meta[hs6] = {
                "mn": text_mn,
                "chapter_mn": ch,
                "heading_mn": hd,
                "leaf_mn": leaf_mn or hd,
                "nat": nats,
            }

    catalog_df = pd.DataFrame(rows)
    return catalog_df, meta, chapter_notes


def build_gaali_classifications(cls_records, valid_hs6, seed=42, test_frac=0.25):
    """gaali.mn-ийн бодит ангиллын жишээнүүдийг цэвэрлэж, leakage-гүй train/test хуваана."""
    valid = set(valid_hs6)
    seen = set()
    rows = []
    for rec in cls_records:
        if not rec.get("isActive", True):
            continue
        code8 = re.sub(r"\D", "", str(rec.get("hsCode") or ""))
        if len(code8) < 6:
            continue
        hs6 = code8[:6]
        if hs6 not in valid:
            continue
        name = _clean_text(rec.get("prdName"))
        desc = _clean_text(rec.get("description"))
        words = [_clean_text(w.get("word")) for w in (rec.get("words") or []) if _clean_text(w.get("word"))]
        parts = []
        for p in [name, desc, *words]:
            if p and p.lower() not in [x.lower() for x in parts]:
                parts.append(p)
        query = ", ".join(parts)
        if not query:
            continue
        key = (query.lower(), hs6)
        if key in seen:
            continue
        seen.add(key)
        rows.append({
            "description": query,
            "hs6": hs6,
            "hs8": code8,
            "group": f"{name.lower()}|{hs6}" if name else f"{query.lower()}|{hs6}",
        })

    df = pd.DataFrame(rows)
    if df.empty:
        return df, df

    # Ижил барааны нэр + ижил hs6 бүлгийг хамтад нь train эсвэл test-д оруулна (leakage-гүй)
    rng = np.random.default_rng(seed)
    groups = np.array(df["group"].unique().tolist(), dtype=object)
    rng.shuffle(groups)
    n_test = max(1, int(round(len(groups) * test_frac)))
    test_groups = set(groups[:n_test])
    test_df = df[df["group"].isin(test_groups)].drop(columns=["group"]).reset_index(drop=True)
    train_df = df[~df["group"].isin(test_groups)].drop(columns=["group"]).reset_index(drop=True)
    return train_df, test_df


def build_catalog_mn_queries(catalog_df, meta, max_rows=5613):
    """Бүх 96 бүлгийг хамарсан албан ёсны монгол нэр томьёоны сургалтын хосууд (self-supervised alignment)."""
    rows = []
    for hs6 in catalog_df["hs6"].tolist():
        m = meta.get(hs6)
        if not m:
            continue
        leaf = (m.get("leaf_mn") or "").strip()
        hd = (m.get("heading_mn") or "").strip()
        ch = (m.get("chapter_mn") or "").strip()
        # "Бусад" гэх мэт ерөнхий нэр бол зүйлийн нэртэй нь хослуулна
        if not leaf or leaf.lower() in GENERIC_MN or len(leaf) < 4:
            if not hd or hd.lower() in GENERIC_MN:
                continue
            q = f"{hd} ({leaf})" if leaf and leaf.lower() not in hd.lower() else hd
        else:
            # Товч байвал зүйлийн нэрийг нэмж утгыг тодорхой болгоно
            q = f"{leaf} — {hd}" if (hd and len(leaf) < 35 and leaf.lower() not in hd.lower()) else leaf
        if len(q) < 4:
            continue
        rows.append({"description": q[:220], "hs6": hs6})
    return pd.DataFrame(rows[:max_rows])
