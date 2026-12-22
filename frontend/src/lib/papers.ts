// The papers a shipment usually needs, and where each stands. What was asked for by free text is counted too, if its name is known.
export const PAPERS = [
  { key: "invoice", label: "Нэхэмжлэх (invoice)", core: true, also: ["нэхэмжлэх", "invoice"] },
  { key: "packing", label: "Баглаа боодлын хуудас (packing list)", core: true, also: ["баглаа боодлын хуудас", "packing list"] },
  { key: "contract", label: "Худалдааны гэрээ", core: true, also: ["гэрээ", "contract"] },
  { key: "transport", label: "Тээврийн баримт (CMR, коносамент, AWB)", core: true, also: ["тээврийн баримт", "cmr", "коносамент", "awb", "bill of lading"] },
  { key: "origin", label: "Гарал үүслийн гэрчилгээ", core: false, also: ["certificate of origin"] },
  { key: "permit", label: "Зөвшөөрөл, лиценз", core: false, also: ["зөвшөөрөл", "лиценз"] },
] as const;
export type PaperKey = (typeof PAPERS)[number]["key"];

/** What staff noted about a paper nobody has to be asked for: it is here, it is not needed, or neither after all. */
export type PaperMark = "in" | "off" | "none";
export type PaperMarks = Partial<Record<PaperKey, PaperMark>>;

/** none: not asked for yet. asked: waits for the client. told: the client says it was sent. in: received. off: not needed. */
export type PaperState = "none" | "asked" | "told" | "in" | "off";
export type Paper = { key: PaperKey; label: string; /** Nearly every shipment needs it. */ core: boolean; state: PaperState; /** The request, while it is open or was the way it came. */ messageId: string | null };

const plain = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");

export const isPaperKey = (v: unknown): v is PaperKey => PAPERS.some((p) => p.key === v);
export const paperLabel = (key: PaperKey) => PAPERS.find((p) => p.key === key)!.label;

/** Which paper of the list a request means, by its name. */
export function paperKey(text: string): PaperKey | null {
  const t = plain(text);
  return PAPERS.find((p) => plain(p.label) === t || (p.also as readonly string[]).includes(t))?.key ?? null;
}

/** `asked`: the shipment's requests, newest first. An open request says more than any mark; a mark more than a closed one. */
export function checklist(marks: PaperMarks, asked: { id: string; text: string; done: boolean; told: boolean }[]): Paper[] {
  return PAPERS.map(({ key, label, core }) => {
    const own = asked.filter((a) => paperKey(a.text) === key);
    const open = own.find((a) => !a.done);
    const mark = marks[key];
    const base = { key, label, core };
    if (open) return { ...base, state: open.told ? "told" : "asked", messageId: open.id };
    if (mark) return { ...base, state: mark, messageId: null };
    return { ...base, state: own.length > 0 ? "in" : "none", messageId: own[0]?.id ?? null };
  });
}

/** Papers nearly every shipment needs that nobody has asked for, received or ruled out. */
export const notAsked = (papers: Paper[]) => papers.filter((p) => p.core && p.state === "none");
