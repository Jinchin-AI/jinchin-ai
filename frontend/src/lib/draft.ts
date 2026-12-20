// The invoice being worked on, kept in this browser (IndexedDB) so a refresh or a closed tab does not lose it.
// Nothing here is sent anywhere.
import type { UploadInfo } from "@/components/invoice/upload-panel";
import type { CostSettings } from "./cost";
import type { Row } from "./rows";
import type { Sent } from "./supplier-letter";
import type { LineInfo } from "./spreadsheet";

/** The signature of each row already in the history, by row number. */
export type Saved = Record<number, string>;

export type Draft = {
  text: string;
  upload: UploadInfo | null;
  hints: (string | null)[];
  infos: LineInfo[];
  rows: Row[];
  total: number;
  seconds: number;
  settings: CostSettings;
  saved: Saved;
  /** The questions sent to the supplier, if any. */
  sent?: Sent | null;
  at: number;
};

const VERSION = 1; // raise when Draft or Row changes shape
export const KEEP_DAYS = 7;

/** A stored draft that can still be opened, or null. */
export function usable(d: unknown, now = Date.now()): Draft | null {
  if (typeof d !== "object" || d === null) return null;
  const { v, at, rows, total } = d as Partial<Draft> & { v?: number };
  if (v !== VERSION || typeof at !== "number" || now - at > KEEP_DAYS * 86_400_000) return null;
  return Array.isArray(rows) && rows.length > 0 && typeof total === "number" ? (d as Draft) : null;
}

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("jinchin", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("draft");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("draft", mode);
      const req = work(tx.objectStore("draft"));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// Private windows and full disks refuse storage: the page then works as before, without a draft.
export async function saveDraft(d: Omit<Draft, "at">): Promise<void> {
  await store("readwrite", (s) => s.put({ ...d, v: VERSION, at: Date.now() }, "current")).catch(() => {});
}

export async function dropDraft(): Promise<void> {
  await store("readwrite", (s) => s.delete("current")).catch(() => {});
}

export async function loadDraft(): Promise<Draft | null> {
  const found = await store("readonly", (s) => s.get("current")).catch(() => null);
  const draft = usable(found);
  if (found && !draft) await dropDraft();
  return draft;
}
