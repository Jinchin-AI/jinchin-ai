// Server-side proxy to the FastAPI backend (backend/app.py). It replaces the old next.config rewrite
// so the shared secret JINCHIN_API_KEY stays on the server and never reaches the browser.
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { refused, signedOut } from "@/lib/server/http";
import { can } from "@/lib/roles";

const API_URL = (process.env.JINCHIN_API_URL || "https://joppari14--jinchin-ai.us-east.modal.run").replace(/\/$/, "");
const API_KEY = process.env.JINCHIN_API_KEY ?? "";

// Only the endpoints the site uses; anything else is not forwarded.
const ALLOWED = /^(health|classify|search|codes|extract|supplier-questions|supplier-reply|chapter-notes\/\d{1,2})$/;
const MAX_BODY = 1_000_000;

// Modal scales to zero; the first request after idle starts a container and loads the model.
export const maxDuration = 120;

async function forward(req: NextRequest, ctx: RouteContext<"/api/[...path]">): Promise<Response> {
  const path = (await ctx.params).path.join("/");
  if (!ALLOWED.test(path)) return Response.json({ detail: "Not found" }, { status: 404 });
  // Everything but the status check needs a signed-in user.
  if (path !== "health") {
    const u = await currentUser();
    if (!u) return signedOut();
    if (!can(u.role, "classify")) return refused();
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (API_KEY) headers["x-jinchin-key"] = API_KEY;
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (ip) headers["x-jinchin-client-ip"] = ip;

  let body: string | undefined;
  if (req.method === "POST") {
    body = await req.text();
    if (body.length > MAX_BODY) return Response.json({ detail: "Илгээсэн мэдээллийн хэмжээ хэтэрсэн байна." }, { status: 413 });
    headers["Content-Type"] = "application/json";
  }

  // Fake replies for development. A production build replaces NODE_ENV, so this block and the mocks are left out of it.
  if (process.env.NODE_ENV === "development" && process.env.JINCHIN_MOCK) {
    const { mockReply } = await import("@/lib/mocks");
    return mockReply(process.env.JINCHIN_MOCK, path, body);
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}/${path}`, { method: req.method, headers, body, cache: "no-store", signal: req.signal });
  } catch {
    return Response.json({ detail: "Сервертэй холбогдож чадсангүй." }, { status: 502 });
  }
  const out = new Headers({ "Content-Type": res.headers.get("content-type") ?? "application/json" });
  const retry = res.headers.get("retry-after");
  if (retry) out.set("Retry-After", retry);
  return new Response(res.body, { status: res.status, headers: out });
}

export const GET = forward;
export const POST = forward;
