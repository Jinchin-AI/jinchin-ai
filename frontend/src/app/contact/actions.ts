"use server";
import { headers } from "next/headers";
import { saveDemoRequest, type DemoRequest } from "@/lib/server/demo-requests";
import { UserError } from "@/lib/server/users";

export type DemoState = { error?: string; sent?: boolean; values?: DemoRequest } | undefined;

// The form is open to anyone: 5 requests an hour from one address. In memory, so a restart clears it.
const LIMIT = 5;
const WINDOW = 60 * 60_000;
const sent = new Map<string, number[]>();

export async function requestDemo(_: DemoState, form: FormData): Promise<DemoState> {
  // A field people never see; only a bot fills it. It is told all went well.
  if (form.get("website")) return { sent: true };

  const field = (k: string) => String(form.get(k) ?? "");
  const values = { name: field("name"), company: field("company"), email: field("email"), phone: field("phone"), volume: field("volume"), message: field("message") };

  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  for (const [k, times] of sent) if (times.every((t) => t <= now - WINDOW)) sent.delete(k);
  const recent = (sent.get(ip) ?? []).filter((t) => t > now - WINDOW);
  if (recent.length >= LIMIT) return { error: "Олон хүсэлт илгээсэн байна. Нэг цагийн дараа дахин оролдоно уу.", values };

  try {
    await saveDemoRequest(values);
  } catch (e) {
    if (e instanceof UserError) return { error: e.message, values };
    console.error("demo request not saved", e);
    return { error: "Хүсэлтийг хадгалж чадсангүй. Түр хүлээгээд дахин илгээнэ үү.", values };
  }
  sent.set(ip, [...recent, now]);
  return { sent: true };
}
