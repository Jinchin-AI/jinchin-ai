# n8n агент (Жинчин AI)

- wf1_classify_one_product.json — нэг барааг ангилах агент: хэл таних, орчуулга, Modal /search-ээс 15 нэр дэвшигч, Gemini-ээр GIR дүрмийн дагуу сонгох, шалгах.
- legacy_*.json — эхний хувилбар (тусдаа Postgres хүснэгтүүд). Одоо ашиглагдахгүй, ажлын явцыг харуулах зорилгоор хадгалав.

Импортлох: n8n → шинэ workflow → ⋯ → Import from File. Дараа нь Gemini credential үүсгэж Chat Model node-уудад сонгоно.
