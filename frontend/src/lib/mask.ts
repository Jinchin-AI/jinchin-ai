// Hides private invoice details before any text leaves the browser.
// Product names, materials and HS codes stay; money, parties, contacts and IDs are replaced by tags.
// Rules are deliberately greedy: hiding too much only costs a little accuracy, leaking costs trust.

export type MaskResult = { text: string; hidden: number };

// A whole line is a party/contact/bank line when it starts with one of these labels (English, Mongolian, Russian, Chinese).
const PRIVATE_LINE_RE =
  /^\s*(seller|buyer|shipper|consignee|exporter|importer|supplier|vendor|sold to|ship to|bill to|notify|company|address|add\.?|tel|phone|fax|mobile|e-?mail|bank|account|a\/c|swift|iban|beneficiary|contact|attn|(?:sub[ \t-]?|grand[ \t]+)?total|нийт|нийлүүлэгч|худалдагч|худалдан авагч|хүлээн авагч|илгээгч|компани|байгууллага|хаяг|утас|факс|и-?мэйл|банк|данс|регистр|ххк|продавец|покупатель|поставщик|грузоотправитель|грузополучатель|отправитель|получатель|плательщик|экспортер|импортер|компания|организация|фирма|адрес|телефон|тел\/факс|тел|моб(?:ильный)?\.?|эл\.?[ \t]?почта|инн\/кпп|инн|кпп|огрн|бик|р\/с|к\/с|сч[её]т-фактура|сч[её]т|контактное лицо|контакт|итого|всего|ооо|оао|зао|пао|ао|ип|卖方|买方|收货人|发货人|供应商|联系人|地址|电话|传真|手机|邮箱|银行|账号|合计|总计|总额)(?=[\s:：."«]|$).*$/gim;
// A company name line in Chinese needs no label: "... 有限公司".
const COMPANY_LINE_RE = /^.*(?:有限公司|股份公司|有限责任公司).*$/gm;
// 1 250,00 (a space or a no-break space between thousands): one amount, hidden whole.
const GROUPED_RE = /(?<![\d.,/-])\d{1,3}(?:[   ]\d{3})+[.,]\d{2}(?![\d.,/-]*\d)/g;

const RULES: [RegExp, string][] = [
  [COMPANY_LINE_RE, "[НУУЦ МӨР]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[ИМЭЙЛ]"],
  [/https?:\/\/\S+|www\.\S+/g, "[ХАЯГ]"],
  // Mongolian personal/company register: two Cyrillic letters + 8 digits.
  [/(?<![А-ЯӨҮЁа-яөүё])[А-ЯӨҮЁ]{2}[ \t]?\d{8}\b/g, "[РД]"],
  // Money with a currency sign or code before or after it (never crosses a line break).
  [/(?:[$€¥£₮₽]|\b(?:USD|EUR|CNY|RMB|MNT|JPY|KRW|RUB)\b|人民币)[ \t ]?-?\d(?:[\d,.]|[   ](?=\d{3}(?!\d)))*/gi, "[ҮНЭ]"],
  [/-?\d(?:[\d,.]|[   ](?=\d{3}(?!\d)))*[ \t ]?(?:[$€¥£₮₽]|\b(?:USD|EUR|CNY|RMB|MNT|JPY|KRW|RUB)\b|төгрөг|юань|руб(?:лей|ля|ль|\.)?|元|人民币)/gi, "[ҮНЭ]"],
  // Invoice / contract numbers: a label, then an id that contains a digit.
  [/\b(?:invoice|inv|contract|order|p\.?o)\.?[ \t]*(?:no\.?|#|№)?[ \t]*[:#]?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}/gi, "[ДУГААР]"],
  // Phone numbers: +976 9911 2233, (86) 10-1234-5678 ...
  [/\+?\(?\d{1,4}\)?[ \t-]?\d{3,4}[ \t-]\d{3,4}(?:[ \t-]\d{2,4})?/g, "[УТАС]"],
  // Long digit runs: bank accounts, IBAN-like ids. HS codes (6-10 digits) are kept.
  [/\b[A-Z]{0,4}\d{11,}\b/g, "[ДАНС]"],
  // Amounts with two decimals and a thousands separator: 1,250.00 / 1 250,00.
  [/\b\d{1,3}(?:[ ,.  ]\d{3})+[.,]\d{2}\b/g, "[ДҮН]"],
];

const NUMBER_RE = /(?<![\d.,/-])\d+(?:,\d{3})*(?:\.\d+)?(?![\d.,/-]*\d)/g;
// 511.11 or 1250,00: two decimals is how prices are printed. Sizes ("2.50 mm") are kept.
const PRICE_RE =
  /(?<![\d.,/-])\d+[.,]\d{2}(?![\d.,/-]*\d)(?![ \t]*(?:mm|cm|m|km|kg|g|mg|l|ml|w|kw|v|a|hz|"|”|inch|in|oz|lb|%|мм|см|м|кг|гр?|л|мл|вт|в)(?![\p{L}\d]))/giu;
// 25 x 4 mm, 60×40×10 cm: a size, never quantity × price.
const SIZE_RE = /\d+(?:[.,]\d+)?(?:[ \t]*[x×*х][ \t]*\d+(?:[.,]\d+)?)+[ \t]*(?:mm|cm|m|мм|см|м|"|”|inch)(?![\p{L}\d])/giu;
const HS_WORD_RE = /\b(?:hs|h\.s\.?|tariff|commodity code|customs code)\b|бткус|гаалийн код|海关|编码/i;

/** Plain prices with no currency sign: quantity × price = amount on one line, or a two-decimal number. */
function maskLinePrices(line: string, hasHsCodes: boolean): MaskResult {
  let hidden = 0;
  const hide = () => {
    hidden++;
    return "[ҮНЭ]";
  };

  const sizes = [...line.matchAll(SIZE_RE)].map((m) => [m.index, m.index + m[0].length]);
  const nums = [...line.matchAll(NUMBER_RE)]
    .filter((m) => !sizes.some(([from, to]) => m.index >= from && m.index < to))
    .map((m) => ({ at: m.index, value: Number(m[0].replaceAll(",", "")) }));
  const money = new Set<number>();
  for (let i = 0; i < nums.length; i++)
    for (let j = i + 1; j < nums.length; j++)
      for (let k = j + 1; k < nums.length; k++) {
        const amount = nums[k].value;
        if (amount >= 10 && Math.abs(nums[i].value * nums[j].value - amount) < 0.02)
          for (const n of [nums[i], nums[j], nums[k]]) money.add(n.at);
      }
  let text = line.replace(NUMBER_RE, (m, at: number) => (money.has(at) ? hide() : m));
  // Before single prices, so "3 000,00" is not cut into "3" and a price.
  text = text.replace(GROUPED_RE, hide);

  // "8471.30" can be an HS code or a price: if the invoice lists HS codes, keep the first one on the line.
  let hsKept = !hasHsCodes;
  text = text.replace(PRICE_RE, (m) => {
    if (!hsKept && /^(?:0[1-9]|[1-9]\d)\d{2}\.\d{2}$/.test(m)) {
      hsKept = true;
      return m;
    }
    return hide();
  });
  return { text, hidden };
}

export function maskText(input: string): MaskResult {
  let hidden = 0;
  let text = input.replace(PRIVATE_LINE_RE, () => {
    hidden++;
    return "[НУУЦ МӨР]";
  });
  const hasHsCodes = HS_WORD_RE.test(input);
  text = text
    .split("\n")
    .map((line) => {
      const masked = maskLinePrices(line, hasHsCodes);
      hidden += masked.hidden;
      return masked.text;
    })
    .join("\n");
  for (const [re, tag] of RULES) {
    text = text.replace(re, () => {
      hidden++;
      return tag;
    });
  }
  return { text, hidden };
}
