"use server";
import { refresh } from "next/cache";
import { QUOTE_LABEL, type QuoteInput, type QuoteStatus, type Sheet } from "@/lib/quote";
import { audit } from "@/lib/server/audit";
import { requireUser, type SessionUser } from "@/lib/server/auth";
import { DecisionError } from "@/lib/server/decisions-store";
import { convertQuote, removeDraft, saveQuote, setQuoteStatus } from "@/lib/server/quotes-store";

type Out<T> = ({ error: string } & Partial<T>) | ({ error?: undefined } & T);

// Who may do what is decided in quotes-store.ts.
async function run<T>(work: (me: SessionUser) => Promise<T>): Promise<Out<T>> {
  const me = await requireUser();
  try {
    return (await work(me)) as Out<T>;
  } catch (e) {
    if (e instanceof DecisionError) return { error: e.message } as Out<T>;
    throw e;
  }
}

export type QuoteDraft = { id: string; number: string; version: string | null; clientId: string | null; clientName: string; days: number; input: QuoteInput; sheet: Sheet };

/** `send`: the client gets it as it is now, so it can no longer be changed. */
export async function saveQuoteAction(draft: QuoteDraft, send: boolean): Promise<Out<{ id: string; version: string }> & { saved?: { id: string; version: string } }> {
  const out = await run(async (me) => {
    const saved = await saveQuote(me, draft);
    if (saved.created) await audit(me, "quote", saved.number, { to: "Ноорог", ref: `/quotes/${saved.id}` });
    return saved;
  });
  if (out.error !== undefined || !send) return out;
  const sent = await statusAction(out.id, "sent");
  // The draft itself is kept, so the page has to know its new version.
  return sent.error ? { error: sent.error, saved: { id: out.id, version: out.version } } : out;
}

export async function statusAction(id: string, status: QuoteStatus): Promise<{ error?: string }> {
  return run(async (me) => {
    const { number, from } = await setQuoteStatus(me, id, status);
    await audit(me, "quote", number, { from: QUOTE_LABEL[from], to: QUOTE_LABEL[status], ref: `/quotes/${id}` });
    refresh();
    return {};
  });
}

export async function removeAction(id: string): Promise<{ error?: string }> {
  return run(async (me) => {
    await audit(me, "quote", await removeDraft(me, id), { from: "Ноорог", to: "Устгасан" });
    return {};
  });
}

export async function convertAction(id: string, to: { clientId: string; declarant: string; due: string }): Promise<Out<{ shipment: string }>> {
  return run(async (me) => {
    const { shipment, number, client } = await convertQuote(me, id, to);
    await audit(me, "shipment", `${client}, ${number} саналаас`, { ref: `/shipments/${shipment}` });
    return { shipment };
  });
}
