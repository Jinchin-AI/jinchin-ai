// Matching invoice lines against items the clerk approved before (exact first, then near-duplicates).

export type MemoryEntry = { code: string; description: string };
export type MemoryHit = MemoryEntry & { similar: boolean };

/** Same item, same key: case, spacing and punctuation do not matter. */
export function memoryKey(description: string): string {
  return description.toLowerCase().replace(/[\s.,;:()"'«»\-]+/g, " ").trim();
}

/** Words that describe the item; bare numbers and one-letter tokens are ignored. */
export function tokens(description: string): Set<string> {
  return new Set(
    memoryKey(description)
      .split(" ")
      .filter((w) => w.length > 1 && !/^\d+([.,]\d+)?$/.test(w)),
  );
}

/** Dice overlap of two word sets, 0..1. */
export function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return (2 * shared) / (a.size + b.size);
}

export const SIMILAR_AT = 0.75;

/** Exact match on the key, otherwise the most similar approved item above SIMILAR_AT. */
export function findMemory(source: string, memory: Map<string, MemoryEntry>): MemoryHit | null {
  const exact = memory.get(memoryKey(source));
  if (exact) return { ...exact, similar: false };
  const mine = tokens(source);
  let best: MemoryEntry | null = null;
  let bestScore = SIMILAR_AT;
  for (const entry of memory.values()) {
    const score = dice(mine, tokens(entry.description));
    if (score >= bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best ? { ...best, similar: true } : null;
}
