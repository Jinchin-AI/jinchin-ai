// Countries of origin as invoices write them, and the trade deals that lower their customs duty.
import { rateOf, type RateKind } from "./tariff";

/** ISO code, the name shown, other spellings. Mongolia's main import partners first. */
const COUNTRIES: [code: string, name: string, ...aliases: string[]][] = [
  ["CN", "Хятад", "CHN", "CHINA", "PRC", "PR CHINA", "БНХАУ", "КНР", "КИТАЙ", "中国"],
  ["RU", "ОХУ", "RUS", "RUSSIA", "RUSSIAN FEDERATION", "ОРОС", "РФ", "РОССИЯ", "俄罗斯"],
  ["JP", "Япон", "JPN", "JAPAN", "ЯПОНИЯ", "日本"],
  ["KR", "БНСУ", "KOR", "KOREA", "SOUTH KOREA", "REPUBLIC OF KOREA", "KOREA REPUBLIC OF", "СОЛОНГОС", "ӨМНӨД СОЛОНГОС", "КОРЕЯ", "韩国"],
  ["US", "АНУ", "USA", "UNITED STATES", "UNITED STATES OF AMERICA", "AMERICA", "АМЕРИК", "США", "美国"],
  ["DE", "Герман", "DEU", "GERMANY", "ХБНГУ", "ГЕРМАНИЯ", "德国"],
  ["KZ", "Казахстан", "KAZ", "KAZAKHSTAN"],
  ["VN", "Вьетнам", "VNM", "VIETNAM", "VIET NAM"],
  ["IN", "Энэтхэг", "IND", "INDIA", "ИНДИЯ"],
  ["TR", "Турк", "TUR", "TURKEY", "TURKIYE", "ТУРЦИЯ"],
  ["IT", "Итали", "ITA", "ITALY", "ИТАЛИЯ"],
  ["PL", "Польш", "POL", "POLAND", "ПОЛЬША"],
  ["FR", "Франц", "FRA", "FRANCE", "ФРАНЦИЯ"],
  ["GB", "Их Британи", "UK", "GBR", "UNITED KINGDOM", "GREAT BRITAIN", "ENGLAND", "АНГЛИ"],
  ["BY", "Беларусь", "BLR", "BELARUS"],
  ["KG", "Киргиз", "KGZ", "KYRGYZSTAN", "КЫРГЫЗСТАН"],
  ["AM", "Армени", "ARM", "ARMENIA", "АРМЕНИЯ"],
  ["TH", "Тайланд", "THA", "THAILAND"],
  ["MY", "Малайз", "MYS", "MALAYSIA"],
  ["ID", "Индонез", "IDN", "INDONESIA"],
  ["SG", "Сингапур", "SGP", "SINGAPORE"],
  ["TW", "Тайвань", "TWN", "TAIWAN", "TAIWAN CHINA", "台湾"],
  ["HK", "Хонконг", "HKG", "HONG KONG", "香港"],
  ["LA", "Лаос", "LAO", "LAOS", "LAO PDR"],
  ["BD", "Бангладеш", "BGD", "BANGLADESH"],
  ["LK", "Шри-Ланка", "LKA", "SRI LANKA"],
  ["NL", "Нидерланд", "NLD", "NETHERLANDS", "HOLLAND"],
  ["BE", "Бельги", "BEL", "BELGIUM"],
  ["ES", "Испани", "ESP", "SPAIN"],
  ["CZ", "Чех", "CZE", "CZECHIA", "CZECH REPUBLIC"],
  ["AT", "Австри", "AUT", "AUSTRIA"],
  ["CH", "Швейцар", "CHE", "SWITZERLAND"],
  ["SE", "Швед", "SWE", "SWEDEN"],
  ["FI", "Финланд", "FIN", "FINLAND"],
  ["UA", "Украин", "UKR", "UKRAINE"],
  ["AU", "Австрали", "AUS", "AUSTRALIA"],
  ["NZ", "Шинэ Зеланд", "NZL", "NEW ZEALAND"],
  ["CA", "Канад", "CAN", "CANADA"],
  ["BR", "Бразил", "BRA", "BRAZIL"],
  ["MN", "Монгол", "MNG", "MONGOLIA"],
];

export const COUNTRY_OPTIONS = COUNTRIES.map(([code, name]) => ({ code, name }));

const plain = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^\p{L}]+/gu, " ")
    .replace(/^\s*(MADE IN|PRODUCT OF|ORIGIN) /, "")
    .trim();
const BY_NAME = new Map(COUNTRIES.flatMap(([code, ...names]) => [code, ...names].map((n): [string, string] => [plain(n), code])));

/** "China", "CN" or "Хятад" -> "CN"; null when the country is not recognised. */
export function originCode(raw: string | null | undefined): string | null {
  return BY_NAME.get(plain(raw ?? "").replace(/^P R CHINA$|^PEOPLE S REPUBLIC OF CHINA$/, "CHINA")) ?? null;
}

export function countryName(code: string): string {
  return COUNTRIES.find(([c]) => c === code)?.[1] ?? code;
}

const DEALS: { kind: RateKind; name: string; members: string[] }[] = [
  { kind: "jp", name: "Япон", members: ["JP"] },
  { kind: "eaeu", name: "ЕАЭЗХ", members: ["RU", "KZ", "BY", "AM", "KG"] },
  { kind: "apta", name: "АПТА", members: ["BD", "CN", "IN", "KR", "LA", "LK"] },
];

export type Preference = { kind: RateKind; name: string; rate: number };

/** Lower duties this code can get with a certificate of origin: from this country, or from any when it is unknown. */
export function preferences(code: string, origin: string | null, on = new Date()): Preference[] {
  const usual = rateOf(code, "mfn", on);
  if (!usual) return [];
  return DEALS.filter((d) => !origin || d.members.includes(origin)).flatMap(({ kind, name }) => {
    const rate = rateOf(code, kind, on);
    return rate && !rate.expired && rate.value < usual.value ? [{ kind, name, rate: rate.value }] : [];
  });
}
