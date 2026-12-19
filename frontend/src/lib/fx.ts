// Customs exchange rates (MNT for one unit of a currency).
import { isoDay, SAVED_FX, TARIFF_DATE } from "./tariff";

export type Fx = { date: string; rates: Record<string, number> };

export const savedFx: Fx = { date: TARIFF_DATE, rates: SAVED_FX };

export const CURRENCIES = Object.keys(SAVED_FX);

let today: Promise<Fx> | null = null;

/** Today's rates, straight from gaali.mn to the browser: the request holds only the date. The saved rates if it does not answer. */
export function todayFx(): Promise<Fx> {
  today ??= (async () => {
    const date = isoDay(new Date());
    const res = await fetch(`https://www.gaali.mn/shared-api/api/exchange?date=${date}&currCode=`, {
      signal: AbortSignal.timeout(6000),
      referrerPolicy: "no-referrer",
    });
    const rates = (await res.json())?.data;
    if (!(rates?.USD > 0)) throw new Error("no rates");
    return { date, rates };
  })().catch(() => {
    today = null;
    return savedFx;
  });
  return today;
}
