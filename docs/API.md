# Жинчин AI API

Сервер ажиллаж байхад бүх endpoint-ийг http://localhost:8000/docs хуудаснаас шууд туршиж болно.

| Endpoint | Зориулалт |
|---|---|
| `POST /classify` | Мөр бүрт агентын сонгосон код, шалтгаан, итгэл, алхмууд, нэр дэвшигчид. |
| `POST /search` | Мөр бүрт хамгийн ойр `k` код (зөвхөн хайлт, LLM-гүй). |
| `POST /codes` | Өгсөн 6 оронтой кодын текст ба 8 оронтой кодууд, жишээ: нийлүүлэгчийн бичсэн код. `{"codes": ["8708.30"]}`. Жагсаалтад байхгүй кодыг алгасна. |
| `GET /chapter-notes/{бүлэг}` | gaali.mn-ийн бүлгийн албан ёсны тайлбар, жишээ: `/chapter-notes/61`. |
| `GET /health` | Сервер бэлэн эсэх, загвар, агентын LLM (`null` бол агентгүй). |
| `GET /` | Backend-ийн энгийн туршилтын хуудас. |

## Хүсэлт

`/classify` ба `/search` ижил хүсэлт авна:

```json
{"items": ["men's knitted cotton t-shirt", "Эрэгтэй хөвөн цамц"], "k": 15}
```

| Талбар | Утга |
|---|---|
| `items` | Барааны тайлбарууд (англи эсвэл монгол). 1–200 мөр, мөр бүрийн эхний 1,000 тэмдэгт. |
| `k` | Агентад өгөх нэр дэвшигчийн тоо, 1–50. Default 15. Бага `k` агентын сонголтыг хязгаарлана. |

## `/classify` хариу

```json
{
  "ms": 2111,
  "results": [
    {
      "description": "Эрэгтэй хөвөн цамц",
      "code": "610510",
      "code_text": "Apparel and clothing accessories; knitted or crocheted > Shirts; men's or boys', knitted or crocheted > Shirts; men's or boys', of cotton, knitted or crocheted",
      "code_text_mn": "Сүлжмэл хувцас болон хувцасны сүлжмэл тоног хэрэгсэл. > Эрэгтэйчүүдийн эсвэл хөвгүүдийн сүлжмэл цамц. > Хөвөн",
      "reason": "Бараа нь эрэгтэй хүний хөвөн даавуун сүлжмэл цамц тул ... 610510 дэд позицид ангилна.",
      "gir_rule": "GIR 1, GIR 6",
      "confidence": 0.85,
      "needs_review": false,
      "decided_by": "agent",
      "steps": [
        {"tool": "translate", "summary": "«Men's cotton shirt»"},
        {"tool": "search_btkus", "summary": "5,613 кодоос топ 15 шүүв (эхнийх: 610510)"},
        {"tool": "gaali_notes", "summary": "61-р бүлгийн албан ёсны тайлбар шалгав"},
        {"tool": "gir_decide", "summary": "610510 (GIR 1, GIR 6) · итгэл 0.85"}
      ],
      "nat_codes": [{"code": "61051000", "mn": "Хөвөн", "en": "Of cotton", "tax_types": ["IMPORT_VAT", "FAVORITE_DUTY"], "pref_countries": ["JP"], "gaali_id": "606fd1b277d1433ac09161bb"}],
      "candidates": [
        {"rank": 1, "hs6": "610510", "text": "...", "text_mn": "...", "similarity": 0.6891, "nat_codes": ["..."]},
        {"rank": 2, "hs6": "610910", "text": "...", "text_mn": "...", "similarity": 0.6529, "nat_codes": ["..."]}
      ]
    }
  ]
}
```

| Талбар | Утга |
|---|---|
| `code`, `code_text`, `code_text_mn` | Санал болгосон 6 оронтой код ба түүний англи, монгол (gaali.mn) шатлалтай текст. |
| `reason` | Монгол хэлээр шалтгаан. |
| `gir_rule` | Ашигласан GIR дүрэм. Агентгүй үед `null`. |
| `confidence` | Итгэл 0–1. Агентгүй үед `null`. |
| `needs_review` | `true` бол зуучлагч заавал шалгана (итгэл < 0.70, асуулттай эсвэл агентгүй). |
| `decided_by` | `agent` эсвэл `retrieval` (агентгүй, эсвэл LLM алдаа гарч хайлтын 1-р кодыг авсан). |
| `steps` | Агентын алхмууд: `translate`, `search_btkus`, `gaali_notes`, `re_search`, `gir_decide`. |
| `clarifying_question`, `quick_replies` | Мэдээлэл дутуу үед л байна: монгол асуулт ба 2–4 хариултын сонголт. Хариултыг тайлбарт нэмж дахин илгээнэ. |
| `nat_codes` | gaali.mn-ийн 8 оронтой үндэсний кодууд: `code`, `mn`, `en`, `tax_types`, `pref_countries`, `lab_required`, `gs_license`, `gaali_id`. |
| `candidates` | `k` нэр дэвшигч: `rank`, `hs6`, `text`, `text_mn`, `similarity`, `nat_codes`. |

`similarity` нь хайлтын оноо (cosine), магадлал биш. `/search` хариу нь `{"ms": ..., "results": [{"description": ..., "candidates": [...]}]}`.

## Алдаа

| Код | Шалтгаан |
|---|---|
| `422` | Хоосон мөр (`"Хоосон тайлбар: мөр [0]"`), мөр 0 эсвэл 200-аас олон, `k` 1–50-аас гадуур. |
| `404` | `/chapter-notes/{бүлэг}`: тайлбаргүй бүлэг. |
| `500` | Серверийн алдаа: серверийн log-ийг шалгана. |

LLM-ийн алдаа (хязгаар, интернэт) хүсэлтийг унагахгүй: тэр мөр `decided_by: "retrieval"` болж хайлтын 1-р кодыг буцаана.

## Жишээ

```python
import requests

r = requests.post("http://localhost:8000/classify", json={"items": ["Эрэгтэй хөвөн цамц"]})
for row in r.json()["results"]:
    print(row["code"], row["confidence"], row.get("clarifying_question"))
```

Windows-ийн терминалаас кирилл тайлбарыг curl-ээр илгээхэд кодчилол эвдэрч болно; Python эсвэл `/docs` хуудсыг ашиглана.

## Frontend холбох

Өөр хаяг дээр ажиллах frontend-ээс дуудах бол `backend/.env`-д `JINCHIN_CORS`-д тэр хаягийг бичнэ (жишээ: `JINCHIN_CORS=https://example.com`). Агенттай нэг мөр ~2 секунд тул олон мөрийг 25-аар хувааж илгээвэл хүлээх хугацаа хэтрэхгүй.
