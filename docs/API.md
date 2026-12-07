# Жинчин AI API

Сервер ажиллаж байхад бүх endpoint-ийг http://localhost:8000/docs хуудаснаас шууд туршиж болно.

| Endpoint | Зориулалт |
|---|---|
| `POST /classify` | Мөр бүрт санал болгосон код, үндэслэл, нэр дэвшигчид. Вэб хуудас үүнийг ашигладаг. |
| `POST /search` | Мөр бүрт хамгийн ойр `k` код (зөвхөн хайлт). |
| `GET /health` | Сервер бэлэн эсэх, загварын нэр, кодын тоо. |
| `GET /` | Вэб хуудас. |

## Хүсэлт

`/classify` ба `/search` ижил хүсэлт авна:

```json
{"items": ["men's knitted cotton t-shirt", "Портланд цемент, 50 кг уут"], "k": 15}
```

| Талбар | Утга |
|---|---|
| `items` | Барааны тайлбарууд, нэг мөрөнд нэг бараа (англи эсвэл монгол). 1–200 мөр. Мөр бүрийн эхний 1,000 тэмдэгтийг ашиглана. |
| `k` | Мөр бүрт буцаах нэр дэвшигчийн тоо, 1–50. Default 15. |

## `/classify` хариу

```json
{
  "ms": 120,
  "results": [
    {
      "description": "men's knitted cotton t-shirt",
      "code": "610910",
      "code_text": "Apparel and clothing accessories; knitted or crocheted > T-shirts, singlets and other vests; knitted or crocheted > T-shirts, singlets and other vests; of cotton, knitted or crocheted",
      "reason": "Хайлтын хамгийн ойр код. Зуучлагч шалгана.",
      "gir_rule": null,
      "confidence": null,
      "needs_review": true,
      "decided_by": "retrieval",
      "candidates": [
        {"rank": 1, "hs6": "610910", "text": "Apparel and clothing accessories; ... of cotton, knitted or crocheted", "similarity": 0.7971},
        {"rank": 2, "hs6": "610510", "text": "Apparel and clothing accessories; ... Shirts; men's or boys', of cotton, knitted or crocheted", "similarity": 0.7667}
      ]
    }
  ]
}
```

| Талбар | Утга |
|---|---|
| `ms` | Сервер дээрх боловсруулалтын хугацаа, миллисекунд. |
| `description` | Оруулсан тайлбар (эхэн, төгсгөлийн хоосон зайг хассан). |
| `code` | Санал болгосон 6 оронтой БТКУС код. |
| `code_text` | Кодын шатлалтай текст: бүлэг > дэд бүлэг > код (англиар). |
| `reason` | Санал болгосон шалтгаан. |
| `gir_rule` | Ашигласан GIR дүрэм. Энэ хувилбарт `null`. |
| `confidence` | Итгэлийн түвшин 0–1. Энэ хувилбарт `null`. |
| `needs_review` | `true` бол зуучлагч заавал шалгана. Энэ хувилбарт үргэлж `true`. |
| `decided_by` | Кодыг юу сонгосон: `retrieval` = хайлтын 1-р үр дүн. |
| `candidates` | `k` нэр дэвшигч, ойроос нь эрэмбэлсэн: `rank`, `hs6`, `text`, `similarity`. |

`similarity` нь тайлбар ба кодын текстийн ойролцоо байдал (cosine). Магадлал биш тул мөр хооронд харьцуулахад тохиромжгүй.

`/search` хариу нь `{"ms": ..., "results": [{"description": ..., "candidates": [...]}]}` хэлбэртэй.

## Алдаа

| Код | Шалтгаан |
|---|---|
| `422` | Хоосон мөр (`"Хоосон тайлбар: мөр [0]"`), мөр 0 эсвэл 200-аас олон, `k` 1–50-аас гадуур. |
| `500` | Серверийн алдаа: серверийн терминалын log-ийг шалгана. |

## Жишээ

Python:

```python
import requests

r = requests.post("http://localhost:8000/classify",
                  json={"items": ["men's knitted cotton t-shirt", "Портланд цемент, 50 кг уут"]})
for row in r.json()["results"]:
    print(row["code"], row["description"])
```

curl (англи тайлбартай):

```bash
curl -X POST http://localhost:8000/classify -H "Content-Type: application/json" \
     -d '{"items": ["men'"'"'s knitted cotton t-shirt"], "k": 5}'
```

Windows-ийн терминалаас кирилл тайлбар curl-ээр илгээхэд кодчилол эвдэрч болно. Монгол тайлбарыг Python эсвэл `/docs` хуудаснаас илгээнэ.

## Frontend холбох

Өөр хаяг дээр ажиллах frontend-ээс дуудах бол `backend/.env`-д `JINCHIN_CORS`-д тэр хаягийг бичнэ (жишээ: `JINCHIN_CORS=https://example.com`).
