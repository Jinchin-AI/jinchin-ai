// The fictional goods of the start page. Codes are real tariff codes (checked in tests/landing-demo.test.mjs);
// the invoice and the companies on it are made up.

export const INVOICE_NO = "INV-2026-0842";
/** `ready: false`: a professional looks at it. The bag's code waits for its material (BAG_ANSWERS); customs offices do not agree on kettles (8516.79 or 8516.10). */
export const INVOICE = [
  { zh: "女士黑色手提包", mn: "Эмэгтэй хар гар цүнх", en: "Women’s black handbag", qty: "300 PCS", price: "128.00", code: "42022100", ready: false },
  { zh: "无线蓝牙耳机", mn: "Утасгүй блютүүт чихэвч", en: "Wireless Bluetooth earphones", qty: "500 PCS", price: "89.00", code: "85183000", ready: true },
  { zh: "男士棉质T恤", mn: "Эрэгтэй хөвөн футболк", en: "Men’s cotton T-shirt", qty: "1,000 PCS", price: "22.00", code: "61091000", ready: true },
  { zh: "电热水壶 1.7L", mn: "Цахилгаан данх, 1.7 л", en: "Electric kettle, 1.7 L", qty: "200 PCS", price: "65.00", code: "85167900", ready: false },
  { zh: "不锈钢保温杯 500ml", mn: "Зэвэрдэггүй ган халуун сав, 500 мл", en: "Stainless steel vacuum bottle, 500 ml", qty: "400 PCS", price: "36.00", code: "96170000", ready: true },
] as const;

/** The bag's line in pieces: for women, black, handbag. */
export const BAG_PARTS = ["女士", "黑色", "手提包"] as const;

/** The codes the bag may have; what tells them apart is its outer surface. */
export const BAG_CODES = ["420221", "420222", "420229"] as const;

/** What the outer surface is made of, and the code each answer leads to. */
export const BAG_ANSWERS = { leather: "42022100", plastic: "42022200", textile: "42022200" } as const;

/** One product in the four languages an invoice may use, and its code. */
export const WORDS = [
  { lang: "zh", flag: "🇨🇳", name: "中文", text: "刹车片" },
  { lang: "ru", flag: "🇷🇺", name: "Русский", text: "Тормозные колодки" },
  { lang: "en", flag: "🇬🇧", name: "English", text: "Brake pads" },
  { lang: "mn", flag: "🇲🇳", name: "Монгол", text: "Тоормосны накладка" },
] as const;
export const WORDS_CODE = "87083000";
