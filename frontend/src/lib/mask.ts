// Hides private invoice details before any text leaves the browser.
// Product names, materials and HS codes stay; money, parties, contacts and IDs are replaced by tags.
// Rules are deliberately greedy: hiding too much only costs a little accuracy, leaking costs trust.

export type MaskResult = { text: string; hidden: number };

// A whole line is a party/contact/bank line when it starts with one of these labels.
const PRIVATE_LINE_RE =
  /^\s*(seller|buyer|shipper|consignee|exporter|importer|supplier|vendor|sold to|ship to|bill to|notify|company|address|add\.?|tel|phone|fax|mobile|e-?mail|bank|account|a\/c|swift|iban|beneficiary|contact|attn|нийлүүлэгч|худалдагч|худалдан авагч|хүлээн авагч|илгээгч|компани|байгууллага|хаяг|утас|факс|и-?мэйл|банк|данс|регистр|ххк|卖方|买方|收货人|发货人|地址|电话|银行|账号)(?=[\s:：.]|$).*$/gim;

const RULES: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[ИМЭЙЛ]"],
  [/https?:\/\/\S+|www\.\S+/g, "[ХАЯГ]"],
  // Mongolian personal/company register: two Cyrillic letters + 8 digits.
  [/(?<![А-ЯӨҮЁа-яөүё])[А-ЯӨҮЁ]{2}[ \t]?\d{8}\b/g, "[РД]"],
  // Money with a currency sign or code before or after it (never crosses a line break).
  [/(?:[$€¥£₮]|\b(?:USD|EUR|CNY|RMB|MNT|JPY|KRW|RUB)\b)[ \t]?-?\d(?:[\d,.]|[ ](?=\d{3}(?!\d)))*/gi, "[ҮНЭ]"],
  [/-?\d(?:[\d,.]|[ ](?=\d{3}(?!\d)))*[ \t]?(?:[$€¥£₮]|\b(?:USD|EUR|CNY|RMB|MNT|JPY|KRW|RUB)\b|төгрөг|юань)/gi, "[ҮНЭ]"],
  // Invoice / contract numbers: a label, then an id that contains a digit.
  [/\b(?:invoice|inv|contract|order|p\.?o)\.?[ \t]*(?:no\.?|#|№)?[ \t]*[:#]?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}/gi, "[ДУГААР]"],
  // Phone numbers: +976 9911 2233, (86) 10-1234-5678 ...
  [/\+?\(?\d{1,4}\)?[ \t-]?\d{3,4}[ \t-]\d{3,4}(?:[ \t-]\d{2,4})?/g, "[УТАС]"],
  // Long digit runs: bank accounts, IBAN-like ids. HS codes (6-10 digits) are kept.
  [/\b[A-Z]{0,4}\d{11,}\b/g, "[ДАНС]"],
  // Amounts with two decimals and a thousands separator: 1,250.00 / 1 250,00.
  [/\b\d{1,3}(?:[ ,.]\d{3})+[.,]\d{2}\b/g, "[ДҮН]"],
];

export function maskText(input: string): MaskResult {
  let hidden = 0;
  let text = input.replace(PRIVATE_LINE_RE, () => {
    hidden++;
    return "[НУУЦ МӨР]";
  });
  for (const [re, tag] of RULES) {
    text = text.replace(re, () => {
      hidden++;
      return tag;
    });
  }
  return { text, hidden };
}
