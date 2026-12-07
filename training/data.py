"""Өгөгдөл ачаалах ба цэвэрлэх.

Гурван эх сурвалжийг интернэтээс шууд татна:
    CROSS        АНУ-ын гаалийн шийдвэрүүд, train / validation / test (Apache-2.0)
    HSCodeComp   онлайн дэлгүүрийн 632 бараа, зөвхөн тест (Apache-2.0)
    HS 2022      БТКУС-ын олон улсын 6 оронтой кодын жагсаалт (ODC-PDDL-1.0)

Өгөгдлийн хураангуйг харах:
    python -m training.data
"""
import json
import re

import pandas as pd

HF = "https://huggingface.co/datasets"
CROSS_URL = HF + "/Dayanand314Krishna/cross_rulings_hts_dataset_for_tariffs/resolve/main/{split}.jsonl"
HSCC_URL = HF + "/ATH-MaaS/HSCodeComp/resolve/main/data/test_data.jsonl"
HSLIST_URL = "https://raw.githubusercontent.com/datasets/harmonized-system/main/data/harmonized-system.csv"


def _flatten(df, split):
    """Chat хэлбэрийн бичлэгийг (асуулт, хариулт) тайлбар + 10 оронтой код болгож задлана."""
    user = df["messages"].apply(lambda m: next(x["content"] for x in m if x["role"] == "user"))
    asst = df["messages"].apply(lambda m: next(x["content"] for x in m if x["role"] == "assistant"))
    return pd.DataFrame({
        "split": split,
        "description": user.str.replace(r"^What is the HTS US Code for\s*", "", regex=True).str.rstrip("?").str.strip(),
        "hts10": asst.str.extract(r"HTS US Code\s*->\s*([\d.]+)")[0].str.replace(".", "", regex=False),
    })


def load_cross():
    """CROSS шийдвэрүүд: split, description, hts10, hs6."""
    cross = pd.concat([_flatten(pd.read_json(CROSS_URL.format(split=s), lines=True), s)
                       for s in ["train", "validation", "test"]], ignore_index=True)
    cross["hs6"] = cross["hts10"].str[:6]
    return cross


def load_codes():
    """5,613 зургаан оронтой код ба хайлтад ашиглах шатлалтай текст: бүлэг > дэд бүлэг > код."""
    hs = pd.read_csv(HSLIST_URL, dtype=str)
    hs = hs[hs["hscode"] != "TOTAL"]
    name = dict(zip(hs["hscode"], hs["description"]))
    sub = hs[hs["level"] == "6"]
    text = (sub["hscode"].str[:2].map(name).fillna("") + " > "
            + sub["parent"].map(name).fillna("") + " > " + sub["description"])
    return pd.DataFrame({"hs6": sub["hscode"].to_numpy(), "text": text.to_numpy()})


_SKIP = ("package", "weight", "brand", "origin", "measurement", "sold in", "each pack", "chemical")


def _attrs_text(s):
    """Барааны шинж чанараас кодод хамааралгүйг (сав баглаа, жин, брэнд...) хасна."""
    try:
        d = json.loads(s) if isinstance(s, str) else (s or {})
    except Exception:
        return ""
    keep = [f"{k}: {v}" for k, v in d.items() if k.lower() != "cn" and not any(w in k.lower() for w in _SKIP)]
    return "; ".join(keep)[:300]


def load_hscodecomp():
    """HSCodeComp: нэр + ангилал + шинж чанарыг нэг тайлбар (query) болгоно."""
    hscc = pd.read_json(HSCC_URL, lines=True)
    hscc["hs6"] = hscc["hs_code"].astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(10).str[:6]
    hscc["query"] = (hscc["product_name"].astype(str) + ". Category: " + hscc["cate_lv1_desc"].astype(str) + " > "
                     + hscc["cate_lv2_desc"].astype(str) + " > " + hscc["cate_lv3_desc"].astype(str) + ". "
                     + hscc["product_attributes"].map(_attrs_text))
    return hscc


def _norm(s):
    return re.sub(r"\s+", " ", str(s).lower()).strip()


def split_clean(cross, codes):
    """train-ийг цэвэрлэж (train, val, test) буцаана.

    train-ээс хасах зүйлс:
      - HS 2022 жагсаалтад байхгүй код (хуучин хэвлэлийн код)
      - val/test-тэй ижил тайлбар (data leakage: тест дээрх оноог хуурмагаар өсгөнө)
      - ижил тайлбар + ижил кодтой давхардсан мөр
    """
    cross = cross.assign(key=cross["description"].map(_norm))
    eval_keys = set(cross.loc[cross["split"] != "train", "key"])
    t0 = cross[cross["split"] == "train"]
    train = (t0[t0["hs6"].isin(set(codes)) & ~t0["key"].isin(eval_keys)]
             .drop_duplicates(subset=["key", "hs6"]).reset_index(drop=True))
    val = cross[cross["split"] == "validation"].reset_index(drop=True)
    test = cross[cross["split"] == "test"].reset_index(drop=True)
    return train, val, test


def cap_per_code(train, max_per_code, seed):
    """Нэг кодод хамгийн ихдээ max_per_code жишээ үлдээнэ (загвар түгээмэл цөөн кодонд хэт дасахгүй)."""
    return (train.sample(frac=1, random_state=seed).groupby("hs6", group_keys=False)
            .head(max_per_code).reset_index(drop=True))


def summary():
    """Эх сурвалж бүрийн мөр, дутуу утга, давхардал, кодын хамрах хүрээг хэвлэнэ."""
    cross, codes, hscc = load_cross(), load_codes(), load_hscodecomp()
    hs6 = set(codes["hs6"])
    train = cross[cross["split"] == "train"]
    counts = train["hs6"].value_counts()

    print("== Эх сурвалж ==")
    print(pd.DataFrame([
        ["CROSS шийдвэрүүд", "сургалт, тест", len(cross), int(cross.isna().sum().sum()),
         int(cross.duplicated(subset=["description"]).sum()), cross["hs6"].nunique()],
        ["HSCodeComp", "тест", len(hscc), int(hscc[["product_name", "hs6"]].isna().sum().sum()),
         int(hscc.duplicated(subset=["query"]).sum()), hscc["hs6"].nunique()],
        ["HS 2022 жагсаалт", "хайлтын сан", len(codes), int(codes.isna().sum().sum()),
         int(codes.duplicated(subset=["hs6"]).sum()), len(hs6)],
    ], columns=["Өгөгдөл", "Зориулалт", "Мөр", "Дутуу утга", "Давхардсан тайлбар", "6 оронтой код"]).to_string(index=False))

    print("\n== CROSS ==")
    print("split:", cross["split"].value_counts().to_dict())
    print(f"train: {counts.size:,} өвөрмөц код, {train['hs6'].str[:2].nunique()} бүлэг;"
          f" 5-аас цөөн жишээтэй код {(counts < 5).mean():.0%}; нэг кодын хамгийн их жишээ {counts.max()}")
    print(f"train-ийн кодын {pd.Series(counts.index).isin(hs6).mean():.0%} нь HS 2022-д байна (бусад нь хуучин хэвлэлийн)")

    clean, val, test = split_clean(cross, hs6)
    print(f"Цэвэрлэсэн train: {len(clean):,} мөр (эх {len(train):,})")

    print("\n== Монголд чухал бүлгүүд, train дахь жишээ ==")
    chapters = {"02": "Мах", "26": "Хүдэр, баяжмал", "27": "Нүүрс, түлш", "41": "Арьс шир", "51": "Ноос, ноолуур",
                "61": "Сүлжмэл хувцас", "84": "Машин механизм", "85": "Цахилгаан хэрэгсэл", "87": "Автомашин"}
    for c, n in chapters.items():
        print(f"  {c} {n:20s} {int((train['hs6'].str[:2] == c).sum()):>6,}")

    print("\n== HSCodeComp ==")
    print(f"Барааны {hscc['hs6'].isin(set(train['hs6'])).mean():.0%} нь CROSS train-д байдаг кодтой,"
          f" {hscc['hs6'].isin(hs6).mean():.0%} нь HS 2022 жагсаалтад байна")


if __name__ == "__main__":
    from . import utf8_output
    utf8_output()
    pd.set_option("display.width", 160)
    summary()
