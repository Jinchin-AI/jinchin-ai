"use client";
// The review workspace in three panels: what waits, everything known about one product, and the decision.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { codeInfo, type Candidate } from "@/lib/api";
import { loadReview, resolveDecision, reviewStep } from "@/lib/decisions";
import { formatCode, formatNatCode, fullCode, isNatOf, leafText } from "@/lib/hs";
import { byPriority, handedOn, RISK_LABEL, RISK_TONE, waitsForClient } from "@/lib/priority";
import { CHANGE_REASON, ESCALATE_REASON, isCorrection, MISSING_FACT, type ChangeReason, type EscalateReason, type MissingFact } from "@/lib/review-reasons";
import { can, ROLE_INFO } from "@/lib/roles";
import type { Handover, Review, ReviewItem } from "@/lib/server/review";
import type { Thread } from "@/lib/server/shipments-store";
import { when } from "@/lib/when";
import { CodeInput, TypeOption } from "./code-input";
import { Loading, PageHead, primary, quiet } from "./dashboard/parts";
import { AlertIcon } from "./icons";
import { useMe } from "./use-me";

type Tab = "mine" | "other" | "answered";
/** What was chosen and typed for a product, kept while the person looks at another. */
type Work = { act?: Act; code?: string; picked?: string | null; typed?: Candidate[]; note?: string; why?: ChangeReason | ""; reason?: EscalateReason | ""; missing?: MissingFact[]; text?: string };
/** pass: to a senior, or back to the declarant. */
type Act = "approve" | "change" | "clarify" | "pass";
type Info = Record<string, Candidate | null>;
const INPUT = "rounded-xl border border-ink/20 bg-paper px-3 py-2.5 text-[15px] placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25";
const NO_SHIP = "none";
const isTab = (v: unknown): v is Tab => v === "mine" || v === "other" || v === "answered";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const shipOf = (x: ReviewItem) => x.ship?.shipId ?? NO_SHIP;
const newAnswer = (x: ReviewItem) => !!x.ship?.asked.some((q) => q.answers.length > 0);
/** What someone else has said comes first, then what waits for nobody, then what waits for the client. */
const rank = (x: ReviewItem) => (x.talk.at(-1)?.kind === "return" ? 0 : waitsForClient(x) ? 3 : newAnswer(x) ? 1 : 2);

/** `start`: what the link that led here asked for. */
export function Queue({ start }: { start: { ship?: string; tab?: string; id?: string } }) {
  const me = useMe();
  const broker = me?.role === "broker";
  /** An administrator reads how it goes and settles nothing. */
  const watch = !!me && !can(me.role, "review");
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(isTab(start.tab) ? start.tab : null);
  const [ship, setShip] = useState(start.ship ?? "");
  const [q, setQ] = useState("");
  const [id, setId] = useState<string | null>(start.id ?? null);
  /** On a phone the list and the product take turns. */
  const [reading, setReading] = useState(!!start.id);
  const [work, setWork] = useState<Record<string, Work>>({});
  const [said, setSaid] = useState("");
  const [info, setInfo] = useState<Info>({});
  const asked = useRef(new Set<string>());
  const detail = useRef<HTMLHeadingElement>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadReview());
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    reload();
  }, [reload]);

  /** Official names and 8-digit codes. null: the server did not answer. */
  const load = useCallback(async (codes: string[], again = false) => {
    const list = codes.filter((c) => again || !asked.current.has(c));
    if (list.length === 0) return;
    for (const c of list) asked.current.add(c);
    const found = await codeInfo(list).catch(() => null);
    const byCode = new Map(found?.map((c) => [c.hs6, c]));
    // A code the tariff does not have is left out of the answer: it has no 8-digit codes.
    setInfo((prev) => ({ ...prev, ...Object.fromEntries(list.map((hs6) => [hs6, found ? (byCode.get(hs6) ?? { rank: 0, hs6, text: "", similarity: 0 }) : null])) }));
  }, []);

  const turn = broker ? "broker" : "senior";
  const lists: Record<Tab, ReviewItem[]> = {
    mine: (data?.items.filter((x) => x.holder === turn) ?? []).toSorted((a, b) => (broker ? rank(a) - rank(b) : 0) || byPriority(a, b)),
    other: data?.items.filter((x) => x.holder !== turn) ?? [],
    answered: data?.answered ?? [],
  };
  // A link to one product opens the list it is in, wherever it has gone meanwhile.
  const home = (Object.keys(lists) as Tab[]).find((t) => lists[t].some((x) => x.decision.id === start.id));
  const now: Tab = tab ?? home ?? "mine";
  const list = lists[now];
  const ships = [...new Map(list.map((x) => [shipOf(x), x.ship?.shipName ?? "Ачаагүй бараа"]))];
  const needle = q.trim().toLowerCase();
  const digits = needle.replaceAll(".", "");
  const found = list.filter(
    (x) =>
      (!ship || shipOf(x) === ship) &&
      (!needle || [x.decision.description, x.ship?.shipName, x.ship?.clientName, x.decision.client_name, x.decision.created_by_name].some((t) => t?.toLowerCase().includes(needle)) || (/^\d+$/.test(digits) && x.decision.chosen_code.startsWith(digits))),
  );
  // A declarant's products of one shipment stand together, in the order of its first one; a senior's go by risk alone.
  const groups: [string, ReviewItem[]][] = broker ? [...Map.groupBy(found, shipOf)] : found.length > 0 ? [["all", found]] : [];
  const shown = groups.flatMap(([, l]) => l);
  const at = Math.max(0, shown.findIndex((x) => x.decision.id === id));
  const current = shown[at] as ReviewItem | undefined;
  const seen = current?.decision;

  useEffect(() => {
    if (!seen) return;
    // Its chosen code for the 8-digit codes, and the others whose Mongolian name was not saved.
     
    load([...new Set([seen.chosen_code, ...seen.candidates.filter((c) => !c.text_mn).map((c) => c.hs6)])]);
  }, [seen, load]);

  function open(next: ReviewItem | undefined, focus = false) {
    setId(next?.decision.id ?? null);
    setReading(!!next);
    if (focus && next) requestAnimationFrame(() => detail.current?.focus());
  }
  function filter(change: () => void) {
    change();
    setId(null);
    setReading(false);
  }

  /** This product leaves the list; the one after it comes up. */
  function leave(x: ReviewItem, what: string, next: Review | null) {
    const after = shown[at + 1] ?? shown[at - 1];
    setSaid(`${what}: ${x.decision.description}`);
    setData((d) => next ?? (d && { items: d.items.filter((y) => y !== x), answered: d.answered.filter((y) => y !== x) }));
    open(after, true);
    if (!next) reload();
  }

  if (!me || (!data && !error)) return <Loading />;
  const tabs: { id: Tab; label: string }[] = broker
    ? [{ id: "mine", label: "Шалгах" }, { id: "other", label: "Ахлахад" }, { id: "answered", label: "Ахлах шийдсэн" }]
    : [{ id: "mine", label: watch ? "Ахлахад байгаа" : "Хянах" }, { id: "other", label: "Мэдүүлэгчид байгаа" }];
  const empty = needle || ship ? "Тохирох бараа алга." : { mine: broker ? "Шалгах бараа алга. Харилцагчийн илгээсэн бараа энд ирнэ." : "Хянах бараа алга. Мэдүүлэгч шилжүүлсэн бараа энд ирнэ.", other: broker ? "Ахлахад шилжүүлсэн бараа алга." : "Мэдүүлэгчид байгаа бараа алга.", answered: "Ахлахын шинэ шийдвэр алга." }[now];

  return (
    <div className="flex w-full max-w-[1360px] flex-col gap-4">
      <div className={reading ? "max-lg:hidden" : ""}>
        <PageHead title={broker ? "Ирсэн бараа" : "Хянах бараа"} of={me.workspace?.name} lead={watch ? "Шийдвэр хүлээж буй код. Та харах эрхтэй, шийдвэрийг мэдүүлэгч, ахлах гаргана." : broker ? "Танд хуваарилсан болон мэдүүлэгчгүй ачааны бараа." : "Мэдүүлэгчийн шилжүүлсэн барааны кодыг шийднэ, эсвэл тайлбартай буцаана."}>
          <button type="button" onClick={reload} className={quiet}>
            Шинэчлэх
          </button>
        </PageHead>
      </div>
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-warn/[0.07] px-5 py-3.5 text-sm">
          <AlertIcon className="size-4 text-warn" /> <span className="font-semibold text-warn">Ачаалж чадсангүй.</span> {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
      {data && (
        <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)] 2xl:grid-cols-[300px_minmax(0,1fr)]">
          <section aria-label="Барааны жагсаалт" className={`flex min-w-0 flex-col gap-3 lg:sticky lg:top-[calc(var(--top)+16px)] lg:max-h-[calc(100dvh-var(--top)-32px)] ${reading ? "max-lg:hidden" : ""}`}>
            <div role="radiogroup" aria-label="Хэнд байгаагаар" className="flex flex-wrap gap-1">
              {tabs.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={now === t.id} onClick={() => filter(() => { setTab(t.id); setShip(""); })} className={`rounded-full px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-brand ${now === t.id ? "bg-brand/10 font-semibold text-brand-strong" : "text-ink/70 hover:bg-ink/5"}`}>
                  {t.label} <span className="tabular">{lists[t.id].length}</span>
                </button>
              ))}
            </div>
            <input value={q} onChange={(e) => filter(() => setQ(e.target.value))} aria-label="Бараа, код, ачаа, харилцагч хайх" placeholder="Бараа, код, ачаа хайх" className={`${INPUT} w-full py-2 text-sm`} />
            {(ships.length > 1 || ship) && (
              <select value={ship} onChange={(e) => filter(() => setShip(e.target.value))} aria-label="Ачаагаар шүүх" className={`${INPUT} w-full py-2 text-sm`}>
                <option value="">Бүх ачаа</option>
                {ship && !ships.some(([key]) => key === ship) && <option value={ship}>Сонгосон ачаа</option>}
                {ships.map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <div className="min-h-0 overflow-y-auto rounded-3xl border border-ink/10 bg-paper p-2">
              {shown.length === 0 && <p className="px-3 py-6 text-sm text-ink/65">{empty}</p>}
              {groups.map(([key, rows]) => (
                <div key={key} role="group" aria-label={broker ? (rows[0].ship?.shipName ?? "Ачаагүй бараа") : "Эрсдэлээр эрэмбэлсэн"} className="flex flex-col pb-2">
                  {broker && (
                  <p className="px-3 pt-2 pb-1 text-xs break-words text-ink/65">
                    <span className="font-semibold text-ink/80">{rows[0].ship?.shipName ?? "Ачаагүй бараа"}</span>
                    {rows[0].ship && ` · ${rows[0].ship.clientName ?? "харилцагчгүй"} · ${rows[0].ship.assignedName ?? "мэдүүлэгчгүй"}`}
                  </p>
                  )}
                  {rows.map((x) => (
                    <button key={x.decision.id} type="button" aria-current={x === current ? "true" : undefined} onClick={() => open(x, true)} className={`flex flex-col gap-1 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-brand ${x === current ? "lg:bg-brand/10" : "hover:bg-ink/[0.04]"}`}>
                      <span className="line-clamp-2 text-[15px] leading-snug font-semibold break-words">{x.decision.description}</span>
                      <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink/70">
                        <span className="tabular font-medium">{fullCode(x.decision.chosen_code, x.decision.nat_code)}</span>
                        <Flag x={x} />
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </section>

          <div className={`min-w-0 ${reading ? "" : "max-lg:hidden"}`}>
            {current ? (
              <>
                <div className="mb-3 flex items-center gap-2 text-sm">
                  <button type="button" onClick={() => setReading(false)} className="font-semibold text-brand lg:hidden">
                    ← Жагсаалт
                  </button>
                  <span className="tabular ml-auto text-ink/65">
                    {at + 1} / {shown.length}
                  </span>
                  <button type="button" disabled={at === 0} onClick={() => open(shown[at - 1], true)} className={quiet}>
                    Өмнөх
                  </button>
                  <button type="button" disabled={at === shown.length - 1} onClick={() => open(shown[at + 1], true)} className={quiet}>
                    Дараах
                  </button>
                </div>
                <Detail
                  key={`${current.decision.id}-${current.holder}-${now}`}
                  x={current}
                  tab={now}
                  broker={broker}
                  watch={watch}
                  head={detail}
                  info={info}
                  load={load}
                  work={work[current.decision.id] ?? {}}
                  onWork={(patch) => setWork((w) => ({ ...w, [current.decision.id]: { ...w[current.decision.id], ...patch } }))}
                  onStay={setData}
                  onLeave={(what, next) => leave(current, what, next)}
                />
              </>
            ) : (
              <div className="flex flex-col items-start gap-3 rounded-3xl border border-ink/10 bg-paper p-7">
                <p className="text-[15px] text-ink/70">{empty}</p>
                {(needle || ship) && (
                  <button type="button" onClick={() => filter(() => { setQ(""); setShip(""); })} className={quiet}>
                    Шүүлтийг арилгах
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The one thing worth knowing before opening it. */
function Flag({ x }: { x: ReviewItem }) {
  const last = x.talk.at(-1)?.kind;
  if (last === "return") return <span className="font-medium text-warn">Ахлах буцаасан</span>;
  if (last === "resolve") return <span className="font-medium text-brand-strong">Ахлах шийдсэн</span>;
  if (waitsForClient(x)) return <span>Харилцагчийн хариу хүлээж байна</span>;
  if (newAnswer(x)) return <span className="font-medium text-brand-strong">Харилцагч хариулсан</span>;
  if (x.risk.level === "high") return <span className="font-medium text-warn">Эрсдэл өндөр</span>;
  return null;
}

function Detail({ x, tab, broker, watch, head, info, load, work, onWork, onStay, onLeave }: {
  x: ReviewItem;
  tab: Tab;
  broker: boolean;
  watch: boolean;
  head: React.RefObject<HTMLHeadingElement | null>;
  info: Info;
  load: (codes: string[], again?: boolean) => void;
  work: Work;
  onWork: (patch: Work) => void;
  /** The product stays on screen with what was added. */
  onStay: (next: Review) => void;
  onLeave: (what: string, next: Review | null) => void;
}) {
  const d = x.decision;
  const form = useRef<HTMLFormElement>(null);
  /** Handed up, or settled already: a declarant only reads it. */
  const reads = watch || tab === "answered" || (broker && x.holder === "senior");
  const act = work.act ?? "approve";
  const code = act === "change" ? (work.code ?? d.chosen_code) : d.chosen_code;
  const labelOf = (c: { hs6: string; text: string; text_mn?: string }) => c.text_mn || info[c.hs6]?.text_mn || c.text;
  const sent = labelOf(d.candidates.find((c) => c.hs6 === d.chosen_code) ?? { hs6: d.chosen_code, text: "" });

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.current?.requestSubmit();
      }}
      className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px] 2xl:grid-cols-[minmax(0,1fr)_340px]"
    >
      <article className="flex min-w-0 flex-col gap-5 rounded-3xl border border-ink/10 bg-paper p-5 md:p-6">
        <header className="flex flex-col gap-1.5">
          <p className="text-[13px] text-ink/65">
            {x.ship ? (
              <>
                <Link href={`/shipments/${x.ship.shipId}`} className="font-semibold text-brand underline-offset-4 hover:underline">
                  {x.ship.shipName}
                </Link>
                {` · ${x.ship.clientName ?? "харилцагчгүй"}`}
              </>
            ) : (
              ["Ачаанд хамаараагүй", d.client_name].filter(Boolean).join(" · ")
            )}
            {` · ${when(d.created_at)} · илгээсэн ${d.created_by_name ?? ""}`}
            {d.submitted_role && ` (${ROLE_INFO[d.submitted_role].label})`}
          </p>
          <h2 ref={head} tabIndex={-1} className="scroll-mt-24 text-xl leading-snug font-semibold tracking-[-0.015em] break-words focus:outline-none">
            {d.description}
          </h2>
        </header>
        <Handovers talk={x.talk} asks={x.holder === "senior"} />
        <section aria-label={tab === "answered" ? "Эцсийн код" : "Илгээсэн код"} className="flex flex-col gap-1.5">
          <p className="text-[13px] text-ink/65">{tab === "answered" ? "Эцсийн код" : d.changed ? "Илгээгчийн сонгосон код" : "AI-ийн санал болгосон код"}</p>
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="tabular text-[clamp(28px,3vw,36px)] leading-none font-bold tracking-[-0.03em]">{fullCode(d.chosen_code, d.nat_code)}</span>
            {!d.nat_code && <span className="text-sm text-warn">8 оронтой код сонгоогүй</span>}
            {d.changed && (
              <span className="text-sm text-ink/65">
                AI: <span className="tabular font-semibold">{formatCode(d.suggested_code)}</span>
              </span>
            )}
          </p>
          {sent && <p className="text-sm text-ink/70">{sent.replaceAll(" > ", " › ")}</p>}
          {tab === "answered" && d.changed_from && (
            <p className="text-sm text-ink/80">
              Илгээсэн <span className="tabular">{formatNatCode(d.changed_from)}</span> кодыг зассан{d.change_reason && `: ${CHANGE_REASON[d.change_reason]}`}
            </p>
          )}
          {d.reason && (
            <p className="text-[15px] leading-relaxed text-ink/85">
              <span className="font-semibold">AI-ийн үндэслэл.</span> {d.reason}
            </p>
          )}
          {d.note && <p className="text-sm text-ink/70">Тэмдэглэл: {d.note}</p>}
        </section>
        {tab !== "answered" && <Measures x={x} />}
        <Compared
          list={d.candidates}
          code={code}
          labelOf={labelOf}
          disabled={reads}
          onPick={(hs6) => {
            onWork(hs6 === d.chosen_code ? { act: "approve" } : { act: "change", code: hs6, picked: null });
            load([hs6]);
          }}
        />
        {x.ship && <ClientTalk thread={x.ship} />}
      </article>

      {watch ? (
        <aside className="flex flex-col gap-1.5 rounded-3xl border border-ink/10 bg-paper p-5">
          <h3 className="text-base font-bold">{x.holder === "senior" ? "Ахлахад байна" : "Мэдүүлэгчид байна"}</h3>
          <p className="text-sm text-ink/70">
            Хүлээж эхэлсэн: {when(x.since)}.{x.holder === "broker" && x.ship && ` Хариуцсан: ${x.ship.assignedName ?? "мэдүүлэгчгүй"}.`}
          </p>
        </aside>
      ) : (
      <Decide form={form} x={x} tab={tab} broker={broker} reads={reads} act={act} code={code} info={info} load={load} labelOf={labelOf} work={work} onWork={onWork} onStay={onStay} onLeave={onLeave} />
      )}
    </div>
  );
}

/** Three different things that are easily taken for one: what the AI says of itself, what the search found, and what could go wrong. */
function Measures({ x: { decision: d, risk } }: { x: ReviewItem }) {
  const best = Math.max(0, ...d.candidates.filter((c) => c.hs6 === d.chosen_code).map((c) => c.similarity));
  const cell = "flex flex-col gap-1 rounded-2xl bg-ink/[0.03] px-4 py-3";
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      <div className={`${cell} sm:col-span-2`}>
        <dt className="flex items-center gap-2 text-[13px] text-ink/70">
          Эрсдэл <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${RISK_TONE[risk.level]}`}>{RISK_LABEL[risk.level]}</span>
        </dt>
        <dd className="text-sm">
          {risk.why.length > 0 ? (
            <ul className="list-disc pl-4">
              {risk.why.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : (
            "Эрсдэлийн шинж илрээгүй. Кодоо өөрөө нягтална уу."
          )}
        </dd>
      </div>
      <div className={cell}>
        <dt className="text-[13px] text-ink/70">AI-ийн итгэл</dt>
        <dd>
          <span className="tabular text-lg font-bold">{d.confidence == null ? "–" : `${Math.round(d.confidence * 100)}%`}</span>
          <span className="block text-xs text-ink/65">AI өөрийн саналдаа {formatCode(d.suggested_code)} хэр итгэлтэй. Зөв байх баталгаа биш.</span>
        </dd>
      </div>
      <div className={cell}>
        <dt className="text-[13px] text-ink/70">Төстэй байдал</dt>
        <dd>
          <span className="tabular text-lg font-bold">{best > 0 ? best.toFixed(2) : "–"}</span>
          <span className="block text-xs text-ink/65">Барааны нэр {formatCode(d.chosen_code)} кодын тайлбартай хэр ойр. Хайлтын оноо, 0–1.</span>
        </dd>
      </div>
    </dl>
  );
}

/** The third panel: one of four decisions, and only what that one needs. */
function Decide({ form, x, tab, broker, reads, act, code, info, load, labelOf, work, onWork, onStay, onLeave }: {
  form: React.RefObject<HTMLFormElement | null>;
  x: ReviewItem;
  tab: Tab;
  broker: boolean;
  reads: boolean;
  act: Act;
  code: string;
  info: Info;
  load: (codes: string[], again?: boolean) => void;
  labelOf: (c: { hs6: string; text: string; text_mn?: string }) => string;
  work: Work;
  onWork: (patch: Work) => void;
  onStay: (next: Review) => void;
  onLeave: (what: string, next: Review | null) => void;
}) {
  const d = x.decision;
  const last = handedOn(x);
  const [typing, setTyping] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const typed = work.typed ?? [];
  const known = [...typed, ...d.candidates];
  const candidates = known.some((c) => c.hs6 === code) ? known : [{ rank: 0, hs6: code, text: "", similarity: 0 }, ...known];
  const nats = info[code]?.nat_codes ?? [];
  const sentNat = code === d.chosen_code ? (d.nat_code ?? null) : null;
  // The only 8-digit code needs no choosing. One picked for other 6 digits no longer counts.
  const nat = (act === "approve" && sentNat) || (isNatOf(work.picked, code) ? work.picked : (sentNat ?? (nats.length === 1 ? nats[0].code : null)));
  const fixes = isCorrection({ code: d.chosen_code, nat: d.nat_code ?? null }, { code, nat });
  // Starts with the sender's note, e.g. the answers to the AI's questions: saving replaces the note.
  const note = work.note ?? d.note ?? "";
  const text = work.text ?? "";
  const reason = work.reason ?? (reads ? (last?.reason ?? "") : "");
  const missing = work.missing ?? (reads ? (last?.missing ?? []) : []);
  const why = work.why ?? "";

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  }
  const submit = () =>
    run(async () => {
      if (tab === "answered") return onLeave("Уншсан", await reviewStep("seen", d.id));
      if (reads || act === "pass") {
        const next = await reviewStep(broker ? "escalate" : "return", d.id, text, { missing, ...(broker && reason ? { reason } : {}) });
        onWork({ text: "" });
        setAdding(false);
        return reads ? onStay(next) : onLeave(broker ? "Ахлахад шилжүүллээ" : "Мэдүүлэгчид буцаалаа", next);
      }
      if (act === "clarify") {
        onStay(await reviewStep("ask", d.id, text));
        onWork({ text: "" });
        return setDone("Асуултыг илгээлээ. Хариу иртэл бараа жагсаалтад үлдэнэ.");
      }
      if (!nat) throw new Error("8 оронтой кодоо сонгоно уу.");
      if (act === "change" && !fixes) throw new Error("Илгээснээс өөр код сонгоно уу, эсвэл «Батлах»-ыг сонгоно уу.");
      await resolveDecision(d.id, code, nat, note.trim() || null, fixes && why ? why : null);
      onLeave(fixes ? "Засаж баталлаа" : "Баталлаа", null);
    });

  const box = "flex flex-col gap-4 rounded-3xl border border-ink/10 bg-paper p-5 xl:sticky xl:top-[calc(var(--top)+16px)] xl:max-h-[calc(100dvh-var(--top)-32px)] xl:overflow-y-auto";
  const label = "flex min-w-0 flex-col gap-1.5 text-xs font-medium text-ink/70";
  const say = (
    <>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-warn">
          <AlertIcon className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}
      <p role="status" className="text-sm text-brand-strong empty:hidden">
        {done}
      </p>
    </>
  );
  const facts = (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-xs font-medium text-ink/70">Дутуу мэдээлэл (заавал биш)</legend>
      {(Object.keys(MISSING_FACT) as MissingFact[]).map((k) => (
        <label key={k} className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" checked={missing.includes(k)} disabled={busy} onChange={(e) => onWork({ missing: e.target.checked ? [...missing, k] : missing.filter((m) => m !== k) })} className="size-4 accent-[var(--brand)]" />
          {MISSING_FACT[k]}
        </label>
      ))}
    </fieldset>
  );
  const passing = (
    <>
      {broker && (
        <label className={label}>
          Шалтгаан
          <select required value={reason} disabled={busy} onChange={(e) => onWork({ reason: e.target.value as EscalateReason })} className={`${INPUT} w-full truncate text-ink`}>
            <option value="">Сонгоно уу</option>
            {Object.entries(ESCALATE_REASON).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      {facts}
      <label className={label}>
        {broker ? `Тайлбар${reason === "other" ? "" : " (заавал биш)"}` : "Юуг тодруулах, засах вэ?"}
        <textarea required={!broker || reason === "other"} rows={3} maxLength={1000} value={text} disabled={busy} onChange={(e) => onWork({ text: e.target.value })} className={`${INPUT} text-ink`} />
      </label>
    </>
  );
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit();
  };

  if (reads)
    return (
      <form ref={form} onSubmit={onSubmit} aria-label="Шийдвэр" className={box}>
        <h3 className="text-base font-bold">{tab === "answered" ? "Ахлах шийдсэн" : "Ахлахад байна"}</h3>
        {tab !== "answered" && !adding && <p className="text-sm text-ink/70">Ахлах мэргэжилтний шийдвэрийг хүлээж байна.</p>}
        {adding && passing}
        {say}
        {tab === "answered" || adding ? (
          <button type="submit" disabled={busy} className={primary}>
            {busy ? "Илгээж байна…" : adding ? "Нэмэх" : "Уншсан"}
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              // The button gives way to a submit button in the same place.
              e.preventDefault();
              setAdding(true);
            }}
            className={quiet}
          >
            Тайлбар нэмэх
          </button>
        )}
      </form>
    );

  const acts: { id: Act; label: string }[] = [
    { id: "approve", label: "Батлах" },
    { id: "change", label: "Засах" },
    { id: "clarify", label: "Тодруулах" },
    ...(broker || x.holder === "senior" ? [{ id: "pass" as const, label: broker ? "Ахлахад" : "Буцаах" }] : []),
  ];
  const chooseNat = nats.length > 0 && (act === "change" || !sentNat);
  const settles = act === "approve" || act === "change";
  const canAsk = !!x.ship?.client;
  return (
    <form ref={form} onSubmit={onSubmit} aria-label="Шийдвэр" className={box}>
      <h3 className="text-base font-bold">Шийдвэр</h3>
      <div role="radiogroup" aria-label="Юу хийх вэ" className="grid grid-cols-2 gap-1 rounded-2xl bg-ink/[0.05] p-1">
        {acts.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={act === a.id} disabled={busy} onClick={() => {
              onWork({ act: a.id });
              setError(null);
              setDone(null);
            }} className={`rounded-xl px-2 py-2 text-sm focus-visible:outline-2 focus-visible:outline-brand ${act === a.id ? "bg-paper font-semibold shadow-sm ring-1 ring-line" : "text-ink/70 hover:text-ink"}`}>
            {a.label}
          </button>
        ))}
      </div>

      {act === "change" && (
        <>
          <label className={label}>
            6 оронтой код
            <select value={code} disabled={busy} onChange={(e) => { if (e.target.value) { onWork({ code: e.target.value, picked: null }); load([e.target.value]); } else setTyping(true); }} className={`${INPUT} tabular w-full truncate font-semibold text-ink`}>
              {candidates.map((c) => {
                const name = labelOf(c);
                return (
                  <option key={c.hs6} value={c.hs6}>
                    {formatCode(c.hs6)}
                    {name && ` — ${leafText(name).slice(0, 60)}`}
                    {c.hs6 === d.suggested_code ? " (AI)" : ""}
                  </option>
                );
              })}
              <TypeOption />
            </select>
          </label>
          {typing && (
            <CodeInput
              label="Код бичих"
              onCancel={() => setTyping(false)}
              onCode={({ cand, nat: typedNat }) => {
                onWork({ code: cand.hs6, picked: typedNat, typed: known.some((c) => c.hs6 === cand.hs6) ? typed : [cand, ...typed] });
                load([cand.hs6]);
                setTyping(false);
              }}
            />
          )}
        </>
      )}
      {settles && chooseNat && (
        <label className={label}>
          8 оронтой код
          <select required value={nat ?? ""} disabled={busy} onChange={(e) => onWork({ picked: e.target.value })} className={`${INPUT} tabular w-full truncate font-semibold text-ink ${nat ? "" : "border-warn"}`}>
            {!nat && <option value="">Сонгоно уу</option>}
            {nat && !nats.some((n) => n.code === nat) && <option value={nat}>{formatNatCode(nat)}</option>}
            {nats.map((n) => (
              <option key={n.code} value={n.code}>
                {formatNatCode(n.code)} — {n.mn.slice(0, 70)}
              </option>
            ))}
          </select>
        </label>
      )}
      {settles && !nat && info[code] === null && (
        <p role="alert" className="text-sm text-warn">
          8 оронтой кодыг ачаалж чадсангүй.{" "}
          <button type="button" onClick={() => load([code], true)} className="font-semibold underline underline-offset-4">
            Дахин оролдох
          </button>
        </p>
      )}
      {act === "change" && fixes && (
        <label className={label}>
          Яагаад зассан бэ?
          <select required value={why} disabled={busy} onChange={(e) => onWork({ why: e.target.value as ChangeReason })} className={`${INPUT} w-full truncate text-ink`}>
            <option value="">Сонгоно уу</option>
            {Object.entries(CHANGE_REASON).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      {settles && (
        <label className={label}>
          {`Тэмдэглэл${act === "change" && why === "other" ? "" : " (заавал биш)"}`}
          <textarea required={act === "change" && why === "other"} value={note} disabled={busy} onChange={(e) => onWork({ note: e.target.value })} rows={3} maxLength={500} className={`${INPUT} resize-none text-sm text-ink`} />
        </label>
      )}
      {act === "clarify" &&
        (canAsk ? (
          <label className={label}>
            Харилцагчаас асуух
            <textarea required rows={3} maxLength={1000} value={text} disabled={busy} onChange={(e) => onWork({ text: e.target.value })} className={`${INPUT} text-ink`} />
          </label>
        ) : (
          <p className="text-sm text-ink/70">Энэ бараанд харилцагч холбогдоогүй тул эндээс асуух боломжгүй. {broker ? "Ачаанд харилцагчийг нь сонгоно уу." : "Мэдүүлэгчид буцааж, юуг тодруулахыг бичнэ үү."}</p>
        ))}
      {act === "pass" && passing}

      {say}
      {(act !== "clarify" || canAsk) && (
        <button type="submit" title="Ctrl + Enter" disabled={busy || (settles && (!nat || (act === "change" && !fixes)))} className={`${primary} tabular`}>
          {busy
            ? "Хадгалж байна…"
            : act === "clarify"
              ? "Асуулт илгээх"
              : act === "pass"
                ? broker ? "Ахлахад шилжүүлэх" : "Мэдүүлэгчид буцаах"
                : act === "change" && !fixes
                  ? "Өөр код сонгоно уу"
                  : nat
                    ? `${act === "change" ? "Засаж батлах" : "Батлах"} · ${formatNatCode(nat)}`
                    : info[code] === undefined
                      ? "Код ачаалж байна…"
                      : "8 оронтой код сонгоно уу"}
        </button>
      )}
      {broker && x.ship && !x.ship.assignedTo && <p className="text-[13px] text-ink/65">Энэ ачаа мэдүүлэгчгүй байна. Батлах, асуух, шилжүүлэхэд танд хуваарилагдана.</p>}
    </form>
  );
}

const SAID = { escalate: "ахлахад шилжүүлсэн", return: "мэдүүлэгчид буцаасан", resolve: "шийдсэн" };

/** Why it was handed on and what declarant and senior told each other. `asks`: a senior has to know, so its absence is said too. */
function Handovers({ talk, asks }: { talk: Handover[]; asks: boolean }) {
  if (talk.length === 0) return asks ? <p className="rounded-2xl bg-ink/[0.04] px-4 py-2.5 text-sm text-ink/70">Мэдүүлэгч шилжүүлсэн шалтгаанаа бичээгүй.</p> : null;
  return (
    <ol aria-label="Мэдүүлэгч, ахлахын яриа" className="flex flex-col gap-2">
      {talk.map((t) => (
        <li key={t.id} className={`flex flex-col gap-1 rounded-2xl px-4 py-3 ${t.kind === "escalate" ? "bg-warn/[0.07]" : "bg-brand/[0.08]"}`}>
          <p className="text-xs text-ink/70">
            <span className="font-semibold">{t.by}</span> {SAID[t.kind]} · {when(t.at)}
          </p>
          {t.reason && <p className="text-[15px] font-semibold">{ESCALATE_REASON[t.reason]}</p>}
          {t.text && <p className="text-[15px] break-words whitespace-pre-wrap">{t.text}</p>}
          {t.missing.length > 0 && <p className="text-sm text-ink/80">Дутуу мэдээлэл: {t.missing.map((m) => MISSING_FACT[m]).join("; ")}</p>}
        </li>
      ))}
    </ol>
  );
}

/** What the client was asked about this product, and what they said. */
function ClientTalk({ thread }: { thread: Thread }) {
  if (thread.asked.length === 0) return null;
  return (
    <section aria-label="Харилцагчийн хариу" className="flex flex-col gap-2 text-[15px]">
      {thread.asked.map((q) => (
        <div key={q.id} className="rounded-2xl bg-ink/[0.04] px-4 py-2.5">
          <p className="text-[13px] text-ink/70">Харилцагчаас асуусан: {q.text}</p>
          {q.answers.map((a, i) => (
            <p key={i} className="font-medium break-words">
              Хариу: {a}
            </p>
          ))}
          {q.open && <p className="text-[13px] text-warn">Харилцагчийн хариуг хүлээж байна</p>}
        </div>
      ))}
    </section>
  );
}

/** A subheading's own words; a bare «Бусад» (other) says nothing without its heading. */
function nameOf(path: string): string {
  const parts = path.split(" > ");
  const leaf = leafText(path);
  const heading = (parts[1] ?? "").replace(/\.$/, "");
  return parts.length > 2 && heading && leaf.length < 40 ? `${leaf} · ${heading}` : leaf;
}

/** The closest codes the search found, by similarity; one click takes one to the decision. */
function Compared({ list, code, labelOf, disabled, onPick }: {
  list: Candidate[];
  code: string;
  labelOf: (c: Candidate) => string;
  disabled: boolean;
  onPick: (hs6: string) => void;
}) {
  const top = [...list].filter((c) => c.similarity > 0).sort((a, b) => b.similarity - a.similarity).slice(0, 3);
  if (top.length < 2) return null;
  return (
    <div className="flex flex-col gap-1 rounded-[18px] bg-ink/[0.04] p-3">
      <p className="px-2 pt-1 pb-1.5 text-sm font-semibold">
        Хайлтаар олдсон ойролцоо код <span className="font-normal text-ink/65">· төстэй байдлаар</span>
      </p>
      {top.map((c) => {
        const on = c.hs6 === code;
        return (
          <button
            key={c.hs6}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onPick(c.hs6)}
            className={`flex flex-col gap-1.5 rounded-xl px-2 py-2 text-left outline-offset-1 transition-colors focus-visible:outline-2 focus-visible:outline-brand ${on ? "bg-paper shadow-[var(--shadow)] ring-1 ring-line" : "hover:bg-paper/60"}`}
          >
            <span className="flex items-center gap-3">
              <span className="tabular w-[72px] shrink-0 text-sm font-bold">{formatCode(c.hs6)}</span>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/10">
                <span className={`block h-full rounded-full ${on ? "bg-brand" : "bg-ink/30"}`} style={{ width: `${Math.max(4, c.similarity * 100)}%` }} />
              </span>
              <span className="tabular w-9 shrink-0 text-right text-[13px] text-ink/65">{c.similarity.toFixed(2)}</span>
            </span>
            <span className="truncate pl-[84px] text-[13px] text-ink/65 max-sm:pl-0">{nameOf(labelOf(c))}</span>
          </button>
        );
      })}
    </div>
  );
}
