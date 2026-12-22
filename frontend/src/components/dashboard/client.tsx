// What a client sees of their shipments: what is needed from them, one card a shipment, and its progress.
import Link from "next/link";
import { asksClient, progress, SHIPMENT_LABEL, type Need, type ShipmentSummary } from "@/lib/shipment";
import { when } from "@/lib/when";
import { CheckIcon } from "../icons";
import { Card, Item, List, primary, quiet, StatusTag } from "./parts";

/** What to do about it, as the button says it. */
function askLabel(needs: Need[]): string {
  const questions = needs.some((n) => n.kind === "question");
  const papers = needs.some((n) => n.kind === "document");
  return questions && papers ? "Хариу өгөх" : questions ? "Асуултад хариулах" : "Бичиг баримт өгөх";
}

const waitsForClient = (s: ShipmentSummary) => asksClient(s).length > 0;

/** The ones that wait for the client first, then as they came: newest change first. */
export const byUrgency = (list: ShipmentSummary[]) => list.toSorted((a, b) => Number(waitsForClient(b)) - Number(waitsForClient(a)));

/** Everything the client has to do, over all shipments. It comes first on the dashboard. */
export function Needs({ ships }: { ships: ShipmentSummary[] }) {
  const list = ships.flatMap((s) => asksClient(s).map((n) => ({ s, n })));
  if (list.length === 0) {
    return ships.length === 0 ? null : (
      <p className="flex items-center gap-2 text-[15px] text-ink/70 lg:col-span-2">
        <CheckIcon className="size-4 text-brand" /> Одоогоор танаас хэрэгтэй зүйл алга.
      </p>
    );
  }
  return (
    <section aria-labelledby="needs" className="flex min-w-0 flex-col gap-3 rounded-3xl border border-warn/40 bg-warn/[0.05] p-5 lg:col-span-2">
      <h2 id="needs" className="text-lg font-bold">
        Танаас хэрэгтэй <span className="tabular text-warn">{list.length}</span>
      </h2>
      <List>
        {list.map(({ s, n }) => (
          <Item
            key={n.id}
            title={n.text}
            detail={[n.kind === "question" ? "Асуулт" : "Бичиг баримт", n.about, s.name].filter(Boolean).join(" · ")}
            end={
              <Link href={`/shipments/${s.id}#need-${n.id}`} aria-label={`${askLabel([n])}: ${n.text}`} className={`${primary} inline-block`}>
                {askLabel([n])}
              </Link>
            }
          />
        ))}
      </List>
    </section>
  );
}

/** Four bars, one for each step. The words are next to it. */
function Bars({ s }: { s: ShipmentSummary }) {
  const wait = waitsForClient(s);
  return (
    <div aria-hidden className="grid grid-cols-4 gap-1">
      {progress(s).map((x) => (
        <span key={x.label} className={`h-1.5 rounded-full ${x.state === "done" ? "bg-brand" : x.state === "now" ? (wait ? "bg-warn" : "bg-brand/40") : "bg-ink/10"}`} />
      ))}
    </div>
  );
}

export function ShipmentCard({ s, now }: { s: ShipmentSummary; now?: number }) {
  const needs = asksClient(s);
  const steps = progress(s);
  const at = steps.find((x) => x.state === "now") ?? steps.at(-1)!;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-3xl border border-ink/10 bg-paper p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-[17px] leading-snug font-bold break-words">{s.name}</h3>
        {needs.length > 0 ? (
          <span className="shrink-0 rounded-full bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">Таны хариу хэрэгтэй</span>
        ) : (
          // What the client has already answered or sent, the company is checking.
          <StatusTag status={s.status === "waiting" ? "checking" : s.status} client />
        )}
      </div>
      <Bars s={s} />
      <p className="text-sm">
        <span className="font-semibold">{at.label}</span>
        {at.note && <span className="text-ink/70"> · {needs.length > 0 ? `${needs.length} зүйл танаас хүлээж байна` : at.note}</span>}
      </p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-ink/65">
          {s.products} бараа · {when(s.updatedAt, now)}
        </span>
        <Link href={`/shipments/${s.id}${needs.length > 0 ? `#need-${needs[0].id}` : ""}`} aria-label={`${s.name}: ${needs.length > 0 ? askLabel(needs) : "явц харах"}`} className={needs.length > 0 ? primary : quiet}>
          {needs.length > 0 ? askLabel(needs) : "Явц харах"}
        </Link>
      </div>
    </li>
  );
}

export const Cards = ({ ships, now }: { ships: ShipmentSummary[]; now?: number }) => (
  <ul className="grid gap-4 lg:grid-cols-2">
    {ships.map((s) => (
      <ShipmentCard key={s.id} s={s} now={now} />
    ))}
  </ul>
);

const START = ["Нэхэмжлэхээ оруулна", "AI-ийн олсон кодыг харна", "Мэдүүлэгчид илгээнэ"];

/** The shipments under way, one card each. */
export function ActiveShipments({ ships, now }: { ships: ShipmentSummary[]; now: number }) {
  const active = byUrgency(ships.filter((s) => s.status !== "released"));
  if (ships.length === 0) {
    return (
      <Card title="Эхний ачаагаа илгээнэ үү" wide>
        <ol className="grid gap-3 sm:grid-cols-3">
          {START.map((t, i) => (
            <li key={t} className="flex items-center gap-3 rounded-2xl bg-ink/[0.03] px-4 py-3 text-[15px]">
              <span className="tabular font-bold text-brand">{i + 1}</span> {t}
            </li>
          ))}
        </ol>
        <Link href="/invoice" className={`${primary} self-start`}>
          Нэхэмжлэх оруулах
        </Link>
      </Card>
    );
  }
  return (
    <section aria-labelledby="active" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="active" className="text-lg font-bold">
          Явж байгаа ачаа <span className="tabular text-ink/65">{active.length}</span>
        </h2>
        <Link href="/shipments" className="shrink-0 text-sm font-semibold text-brand underline-offset-4 hover:underline">
          Бүх ачаа ({ships.length})
        </Link>
      </div>
      {active.length === 0 ? <p className="text-sm text-ink/65">Бүх ачаа {SHIPMENT_LABEL.released.toLowerCase()}.</p> : <Cards ships={active.slice(0, 6)} now={now} />}
    </section>
  );
}

/** The four steps with their dates. */
export function Timeline({ s }: { s: ShipmentSummary }) {
  const steps = progress(s);
  const wait = waitsForClient(s);
  return (
    <ol aria-label="Ачааны явц" className="flex flex-col">
      {steps.map((x, i) => (
        <li key={x.label} aria-current={x.state === "now" ? "step" : undefined} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className={`absolute top-6 bottom-0 left-[11px] w-0.5 ${x.state === "done" ? "bg-brand" : "bg-ink/15"}`} />}
          <span
            aria-hidden
            className={`relative flex size-6 shrink-0 items-center justify-center rounded-full ${
              x.state === "done" ? "bg-brand text-on-brand" : x.state === "now" ? `border-2 bg-paper ${wait ? "border-warn" : "border-brand"}` : "border-2 border-ink/15 bg-paper"
            }`}
          >
            {x.state === "done" ? <CheckIcon className="size-3.5" /> : x.state === "now" && <span className={`size-2 rounded-full ${wait ? "bg-warn" : "bg-brand"}`} />}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className={`text-[15px] leading-tight ${x.state === "next" ? "text-ink/65" : "font-semibold"}`}>
              {x.label}
              <span className="sr-only">{x.state === "done" ? " (дууссан)" : x.state === "now" ? " (одоо)" : " (дараа)"}</span>
            </p>
            {(x.at || x.note) && <p className="mt-0.5 text-[13px] text-ink/70">{[x.at && when(x.at), x.note].filter(Boolean).join(" · ")}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
