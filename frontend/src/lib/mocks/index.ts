// Fake backend replies for working on the site without the backend. Only `npm run dev` can use them:
// set JINCHIN_MOCK in .env.local to a file name in this folder, e.g. JINCHIN_MOCK=clarification.
// The codes and their texts are real tariff data. `model` is "mock", which decisions.ts refuses to save.
import type { Candidate, ClassifyResult } from "../api";
import clarification from "./clarification.json" with { type: "json" };
import lowConfidence from "./low-confidence.json" with { type: "json" };
import missingNationalCode from "./missing-national-code.json" with { type: "json" };
import multipleNationalCodes from "./multiple-national-codes.json" with { type: "json" };
import retrievalOnly from "./retrieval-only.json" with { type: "json" };
import serverError from "./server-error.json" with { type: "json" };
import success from "./success.json" with { type: "json" };

type Mock = { status: number; body: { ms: number; results: ClassifyResult[] } | { detail: string } };

export const MOCKS = new Map<string, Mock>([
  ["success", success],
  ["clarification", clarification],
  ["low-confidence", lowConfidence],
  ["retrieval-only", retrievalOnly],
  ["multiple-national-codes", multipleNationalCodes],
  ["missing-national-code", missingNationalCode],
  ["server-error", serverError],
]);

/** The reply to one backend request. `path` has no leading slash, as in the /api route. */
export function mockReply(name: string, path: string, body?: string): Response {
  const mock = MOCKS.get(name);
  if (!mock) {
    // Never fall back to the real backend: the developer believes the replies are fake.
    const detail = `JINCHIN_MOCK="${name}" is unknown. Use one of: ${[...MOCKS.keys()].join(", ")}`;
    console.error(detail);
    return Response.json({ detail }, { status: 500 });
  }
  if (!("results" in mock.body)) return Response.json(mock.body, { status: mock.status });

  const [result] = mock.body.results;
  if (path === "health") return Response.json({ status: "ok", model: "mock", agent: result.decided_by === "agent" ? "mock" : null });
  if (path === "classify") {
    const { items } = JSON.parse(body ?? "{}") as { items: string[] };
    // An answer to the question is sent as "description (answer)". Any answer settles it.
    const reply = (item: string) => (name === "clarification" && item.endsWith(")") ? success.body.results[0] : result);
    return Response.json({ ...mock.body, results: items.map((item) => ({ ...reply(item), description: item })) });
  }
  if (path === "codes") {
    const { codes } = JSON.parse(body ?? "{}") as { codes: string[] };
    const known = codes.map((code) => result.candidates.find((c) => c.hs6 === code)).filter((c): c is Candidate => !!c);
    return Response.json({ results: known });
  }
  return Response.json({ detail: "No mock for this endpoint" }, { status: 404 });
}
