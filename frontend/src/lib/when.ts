// Moments as people read them, in Ulaanbaatar time. The same text on the server and in the browser.
const UB = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function parts(t: number) {
  const p = Object.fromEntries(UB.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, md: `${p.month}/${p.day}`, hm: `${p.hour}:${p.minute}` };
}

/** The day it is in Ulaanbaatar: "2026-12-22". */
export const ubDay = (t: number) => parts(t).day;

/** How long something has waited: "12 мин", "5 цаг", "3 өдөр". */
export function waited(at: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  return min < 60 ? `${min} мин` : min < 24 * 60 ? `${Math.floor(min / 60)} цаг` : `${Math.floor(min / 1440)} өдөр`;
}

/** "Өнөөдөр 14:32", "Өчигдөр 09:05", "12/18 16:40". */
export function when(at: number | string, now = Date.now()): string {
  const a = parts(typeof at === "string" ? Date.parse(at) : at);
  if (a.day === parts(now).day) return `Өнөөдөр ${a.hm}`;
  if (a.day === parts(now - 86_400_000).day) return `Өчигдөр ${a.hm}`;
  return `${a.md} ${a.hm}`;
}
