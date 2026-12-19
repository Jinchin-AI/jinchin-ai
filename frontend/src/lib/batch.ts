// How much of an invoice has been classified, so an unfinished one is never exported.

export type Batch = { total: number; done: number; left: number; complete: boolean };

/** `total` is the number of products uploaded, stored when classification starts. */
export function batchOf(total: number, classified: number): Batch {
  const left = Math.max(0, total - classified);
  return { total, done: classified, left, complete: total > 0 && left === 0 };
}

/**
 * Rows after new results arrive: classified rows (and the clerk's edits) stay, only the missing ones are added.
 * `results` starts at product number `start`, which is above 0 when the remaining products are retried.
 */
export function appendRows<R, T>(kept: T[], results: R[], start: number, toRow: (result: R, index: number) => T): T[] {
  return [...kept, ...results.slice(kept.length - start).map((r, j) => toRow(r, kept.length + j))];
}
