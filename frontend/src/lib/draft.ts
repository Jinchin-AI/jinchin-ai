// Invoices worked on in this browser (IndexedDB), so a refresh, a closed tab or the next invoice does not lose them.
// Nothing here is sent anywhere.
import type { UploadInfo } from "@/components/invoice/upload-panel";
import type { CostSettings } from "./cost";
import type { Packing } from "./packing";
import type { Row } from "./rows";
import type { Sent } from "./supplier-letter";
import type { LineInfo } from "./spreadsheet";

/** The signature of each row already in the history, by row number. */
export type Saved = Record<number, string>;

export type Draft = {
  /** Absent on drafts saved before the list existed. */
  id?: string;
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
  /** The packing list read against the invoice, if any. */
  packing?: Packing | null;
  at: number;
};

/** One entry of the list: enough to choose one, without loading the whole invoice. */
export type Shipment = {
  id: string;
  name: string;
  at: number;
  products: number;
  ready: number;
  /** Products still to check, or not classified yet. */
  open: number;
  /** File name of the packing list read against it. */
  packing: string | null;
};

const VERSION = 1; // raise when Draft or Row changes shape
export const KEEP_DAYS = 30;
export const MAX_SHIPMENTS = 30;
const DAY = 86_400_000;
const INDEX = "shipments";
const key = (id: string) => `ship:${id}`;

/** A stored draft that can still be opened, or null. */
export function usable(d: unknown, now = Date.now()): Draft | null {
  if (typeof d !== "object" || d === null) return null;
  const { v, at, rows, total } = d as Partial<Draft> & { v?: number };
  if (v !== VERSION || typeof at !== "number" || now - at > KEEP_DAYS * DAY) return null;
  return Array.isArray(rows) && rows.length > 0 && typeof total === "number" ? (d as Draft) : null;
}

export function summary(d: Draft & { id: string }): Shipment {
  return {
    id: d.id,
    name: d.upload?.sheet.fileName ?? "Бичсэн бараа",
    at: d.at,
    products: d.total,
    ready: d.rows.filter((r) => r.state === "ready").length,
    open: d.rows.filter((r) => r.state === "check").length + d.total - d.rows.length,
    packing: d.packing?.fileName ?? null,
  };
}

/** The list as kept: newest first, recent ones only, at most MAX_SHIPMENTS. */
export function keep(list: Shipment[], now = Date.now()): Shipment[] {
  return list
    .filter((s) => now - s.at <= KEEP_DAYS * DAY)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_SHIPMENTS);
}

/** A new id; crypto.randomUUID needs https, and a phone on the office network may use plain http. */
export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("jinchin", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("draft");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** One transaction; resolves once it is written. */
async function withStore<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    const tx = db.transaction("draft", mode);
    const written = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const out = await work(tx.objectStore("draft"));
    await written;
    return out;
  } finally {
    db.close();
  }
}

const listIn = async (s: IDBObjectStore) => ((await done(s.get(INDEX))) as Shipment[] | undefined) ?? [];

/** Write the list, and delete the invoices that dropped out of it. */
function putList(s: IDBObjectStore, before: Shipment[], next: Shipment[]) {
  for (const gone of before) if (!next.some((x) => x.id === gone.id)) s.delete(key(gone.id));
  s.put(next, INDEX);
}

// Private windows and full disks refuse storage: the page then works as before, without a list.

/** Invoices in this browser, newest first. A draft saved before the list existed joins it. */
export async function listShipments(): Promise<Shipment[]> {
  return withStore("readwrite", async (s) => {
    const before = await listIn(s);
    const old = await done(s.get("current"));
    let list = before;
    if (old !== undefined) {
      s.delete("current");
      const draft = usable(old);
      if (draft) {
        const id = newId();
        s.put({ ...draft, id, v: VERSION }, key(id));
        list = [summary({ ...draft, id }), ...list];
      }
    }
    const kept = keep(list);
    putList(s, list, kept);
    return kept;
  }).catch(() => []);
}

export async function loadShipment(id: string): Promise<Draft | null> {
  const found = await withStore("readonly", (s) => done(s.get(key(id)))).catch(() => null);
  const d = usable(found);
  return d ? { ...d, id } : null;
}

export async function saveShipment(d: Omit<Draft, "at"> & { id: string }): Promise<void> {
  const record = { ...d, v: VERSION, at: Date.now() };
  await withStore("readwrite", async (s) => {
    const before = await listIn(s);
    s.put(record, key(d.id));
    putList(s, before, keep([summary(record), ...before.filter((x) => x.id !== d.id)]));
  }).catch(() => {});
}

export async function dropShipment(id: string): Promise<void> {
  await withStore("readwrite", async (s) => {
    const before = await listIn(s);
    s.delete(key(id));
    putList(s, before, before.filter((x) => x.id !== id));
  }).catch(() => {});
}
