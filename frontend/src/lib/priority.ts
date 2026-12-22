// The order codes are checked in: the riskiest first, and among equals the one that has waited longest.
import type { ReviewItem } from "./server/review";

const LEVEL = { high: 0, medium: 1, low: 2 };
export const RISK_LABEL = { high: "Өндөр", medium: "Дунд", low: "Бага" };
export const RISK_TONE = { high: "bg-warn/15 text-warn", medium: "bg-ink/[0.07] text-ink/80", low: "bg-brand/10 text-brand-strong" };

/** The client was asked and has not answered. */
export const waitsForClient = (x: Pick<ReviewItem, "ship">) => !!x.ship?.asked.some((q) => q.open);
/** The last hand-over to a senior: why, and what is not known. */
export const handedOn = (x: Pick<ReviewItem, "talk">) => x.talk.findLast((t) => t.kind === "escalate") ?? null;

/** What cannot be settled until the client answers goes last. */
export const byPriority = (a: Pick<ReviewItem, "ship" | "risk" | "since">, b: Pick<ReviewItem, "ship" | "risk" | "since">) =>
  Number(waitsForClient(a)) - Number(waitsForClient(b)) || LEVEL[a.risk.level] - LEVEL[b.risk.level] || Date.parse(a.since) - Date.parse(b.since);
