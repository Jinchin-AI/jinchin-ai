// Deadlines: a day in Ulaanbaatar, "2026-12-24". They are the company's own; a client never sees them.
import { ubDay } from "./when";

const DAY = 86_400_000;
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v);
  // 2026-02-30 would roll over to March.
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** Whole days from today to the deadline: 0 today, negative when it has passed. */
export const daysLeft = (due: string, now: number): number => Math.round((Date.parse(due) - Date.parse(ubDay(now))) / DAY);

/** `days` later, as a day. */
export const addDays = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** late: passed. soon: today or within two days. */
export type DueState = "late" | "soon" | "ok";
export function dueState(s: { due: string | null; status: string }, now: number): DueState | null {
  if (!s.due || s.status === "released") return null;
  const n = daysLeft(s.due, now);
  return n < 0 ? "late" : n <= 2 ? "soon" : "ok";
}

export function dueText(due: string, now: number): string {
  const n = daysLeft(due, now);
  return n < 0 ? `${-n} өдөр хэтэрсэн` : n === 0 ? "Өнөөдөр дуусна" : n === 1 ? "Маргааш дуусна" : `${n} өдөр үлдсэн`;
}

/** "12/24" */
export const shortDay = (day: string) => day.slice(5).replace("-", "/");
