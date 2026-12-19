// Amounts and currencies as invoices write them. Used in the browser only: prices are never sent.

const CURRENCY_WORDS: [RegExp, string][] = [
  [/\b(USD|US\$)|доллар/i, "USD"],
  [/\b(CNY|RMB|CNH)\b|юань|元/i, "CNY"],
  [/\bEUR\b|€|евро/i, "EUR"],
  [/\bRUB\b|₽|рубл|руб(?!\p{L})/iu, "RUB"],
  [/\bJPY\b|иен|円/i, "JPY"],
  [/\bKRW\b|₩|вон(?!\p{L})/iu, "KRW"],
  [/\bGBP\b|£/i, "GBP"],
  [/\bKZT\b|₸|тенге/i, "KZT"],
  [/\bTRY\b|₺/i, "TRY"],
  [/\bMNT\b|₮|төгрөг/i, "MNT"],
  [/\b(CHF|HKD|SGD|AUD|CAD|INR|PLN)\b/i, ""],
  [/HK\$/i, "HKD"],
  [/\$/, "USD"],
  [/¥/, "CNY"],
];

/** The currency named in a text ("Total (USD)", "¥1,200"), or null. */
export function currencyIn(text: string): string | null {
  for (const [re, code] of CURRENCY_WORDS) {
    const m = text.match(re);
    if (m) return code || m[0].toUpperCase();
  }
  return null;
}

/** "2,250.00", "1 250,50", "$1,200" -> a number; null when it is not one amount. */
export function parseAmount(raw: string | null | undefined): number | null {
  let s = (raw ?? "").replace(/[^\d.,\s\u00a0'’-]/g, "").replace(/[\s\u00a0'’]/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const comma = s.lastIndexOf(",");
  const dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    // The last of the two is the decimal sign.
    s = comma > dot ? s.replaceAll(".", "").replace(",", ".") : s.replaceAll(",", "");
  } else if (comma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replaceAll(",", "") : s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    s = s.replaceAll(".", "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "1,234,568₮" */
export function mnt(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")}₮`;
}

/** 3.5 -> "3.5%", 1.5625 -> "1.56%" */
export function percent(n: number): string {
  return `${Math.round(n * 100) / 100}%`;
}
