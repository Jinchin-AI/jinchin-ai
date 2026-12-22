import { useEffect, useRef, useState } from "react";
import { closestCodes } from "@/lib/api";
import { formatCode, formatNatCode } from "@/lib/hs";
import { tally } from "@/lib/ask";
import type { Row } from "@/lib/rows";
import { useCalm } from "../use-calm";
import { Ring } from "./ring";
import { outline } from "./styles";

/** Products classified per request: backend/agent.py runs 10 in parallel. */
export const CHUNK = 10;
const STAY = 1700; // ms the finished list stays before the results open by themselves

/** Shown while the AI works: the tariff as a ring, and the invoice filling up beside it. */
export function Working({ file, items, rows, running, waitUntil, onStop, onClose }: {
  file: string;
  items: string[];
  rows: Row[];
  running: boolean;
  /** The server asked to wait until this time. */
  waitUntil: number | null;
  onStop: () => void;
  onClose: () => void;
}) {
  /** The closest codes the search found for the first products; empty until it answers. */
  const [found, setFound] = useState<string[][]>([]);
  const [step, setStep] = useState(0);
  const [first] = useState(() => (rows.length === 0 ? items.slice(0, CHUNK) : []));
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (first.length === 0) return;
    const stop = new AbortController();
    // Only for the picture: without it the ring still turns.
    closestCodes(first, stop.signal).then(setFound, () => {});
    return () => stop.abort();
  }, [first]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setStep((n) => n + 1), 900);
    return () => clearInterval(id);
  }, [running]);

  const complete = rows.length === items.length;
  useEffect(() => {
    if (running) return;
    const id = setTimeout(onClose, complete ? STAY : 0);
    return () => clearTimeout(id);
  }, [running, complete, onClose]);

  useEffect(() => {
    // Only the list moves, not the page.
    const box = list.current;
    const row = box?.children[Math.max(0, rows.length - 1)] as HTMLElement | undefined;
    if (box && row) box.scrollTo({ top: row.offsetTop - box.offsetTop - box.clientHeight / 2, behavior: "smooth" });
  }, [rows.length]);

  // The products of the request being answered, shown one after another.
  const active = running ? Math.min(CHUNK, items.length - rows.length) : 0;
  const current = active > 0 ? rows.length + (step % active) : -1;
  const glow = rows.length === 0 ? (found[current] ?? EMPTY) : EMPTY;
  const { ready } = tally(rows);
  const left = rows.length - ready;

  return (
    <section aria-label="Барааны код хайж байна" className="anim-fade-in flex flex-col gap-3 rounded-3xl bg-ink/[0.03] p-3 md:p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-paper px-4 py-3 shadow-sm">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{file}</p>
          <p role="status" className="text-xs text-ink/65">
            {running ? `${items.length} бараа` : left > 0 ? `${ready} бэлэн, ${left} асуулт` : "Бүгд бэлэн"}
          </p>
        </div>
        <button type="button" onClick={onStop} className={`${outline} ${running ? "" : "invisible"}`}>
          Зогсоох
        </button>
      </div>

      <div className="grid gap-3 lg:h-[clamp(440px,calc(100dvh-230px),720px)] lg:grid-cols-[minmax(0,390px)_minmax(0,1fr)]">
        <ol ref={list} className="overflow-y-auto rounded-2xl bg-paper max-lg:order-2 max-lg:max-h-72 lg:min-h-0">
          {items.map((text, i) => {
            const row = rows[i];
            return (
              <li
                key={i}
                className={`grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-ink/10 px-4 py-3 text-sm leading-snug transition-colors duration-500 last:border-b-0 ${
                  i === current ? "bg-brand/10 font-semibold text-brand-strong" : row ? "" : "text-ink/65"
                }`}
              >
                <span className="tabular text-xs opacity-70">{i + 1}</span>
                <span className="line-clamp-2 break-words">{text}</span>
                {row && (
                  <span className={`tabular anim-land font-bold ${row.state === "ready" ? "text-brand" : "text-warn"}`} style={{ animationDelay: `${(i % CHUNK) * 90}ms` }}>
                    {row.nat ? formatNatCode(row.nat) : formatCode(row.code)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        <div className="relative overflow-hidden rounded-2xl bg-paper max-lg:h-[380px] lg:min-h-0">
          <div className="absolute inset-x-3 top-3 bottom-11">
            <Ring glow={glow} landed={rows.map((r) => ({ hs6: r.code, ok: r.state === "ready" }))} done={!running} />
            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
              {glow.length > 0 ? <Rolling key={current} codes={glow} /> : <p className={`${big} text-ink`}>{`${rows.length} / ${items.length}`}</p>}
              <p className="mx-auto mt-2 line-clamp-2 min-h-10 max-w-[9rem] sm:max-w-[13rem] text-sm leading-snug text-ink/70">{items[current] ?? ""}</p>
            </div>
          </div>
          <p className="absolute inset-x-0 bottom-3.5 px-4 text-center text-[13px] text-ink/65">
            {waitUntil ? <Waiting until={waitUntil} /> : running ? "5,613 кодоос хайж байна" : ""}
          </p>
        </div>
      </div>
    </section>
  );
}

const big = "tabular text-[34px] leading-none font-bold tracking-[-0.5px] md:text-[42px]";
const EMPTY: string[] = [];

/** The codes being compared, one after another. */
function Rolling({ codes }: { codes: string[] }) {
  const [n, setN] = useState(0);
  const calm = useCalm();
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setN((v) => v + 1), 110);
    return () => clearInterval(id);
  }, [calm]);
  return (
    <p aria-hidden className={`${big} text-brand`}>
      {formatCode(codes[n % codes.length])}
    </p>
  );
}

function Waiting({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <>{`Сервер ачаалалтай байна. ${Math.max(1, Math.ceil((until - now) / 1000))} секундийн дараа үргэлжилнэ.`}</>;
}
