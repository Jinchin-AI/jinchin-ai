import { useEffect, useRef, useState } from "react";
import { closestCodes } from "@/lib/api";
import { formatCode, formatNatCode } from "@/lib/hs";
import { tally } from "@/lib/ask";
import type { Row } from "@/lib/rows";
import { Ring } from "./ring";

/** Products classified per request: backend/agent.py runs 10 in parallel. */
export const CHUNK = 10;
const STAY = 1700; // ms the finished list stays before the results open by themselves

/** The whole screen while the AI works: the tariff as a ring, and the invoice filling up beside it. */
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

  useEffect(() => {
    if (running) return;
    const id = setTimeout(onClose, STAY);
    return () => clearTimeout(id);
  }, [running, onClose]);

  useEffect(() => {
    list.current?.children[Math.max(0, rows.length - 1)]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [rows.length]);

  // The products of the request being answered, shown one after another.
  const active = running ? Math.min(CHUNK, items.length - rows.length) : 0;
  const current = active > 0 ? rows.length + (step % active) : -1;
  const glow = rows.length === 0 ? (found[current] ?? EMPTY) : EMPTY;
  const { ready } = tally(rows);
  const left = rows.length - ready;

  return (
    <section aria-label="Барааны код хайж байна" className="anim-fade-in fixed inset-0 z-50 grid bg-night text-[#e4f5ea] max-lg:grid-rows-[minmax(0,1fr)_38vh] lg:grid-cols-[minmax(340px,430px)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col bg-night-2 pt-7 max-lg:order-2 max-lg:pt-4">
        <div className="px-6 pb-4">
          <p className="truncate text-lg font-semibold">{file}</p>
          <p role="status" className="text-sm text-[#a5cdb5]">
            {running ? `${items.length} барааны код хайж байна` : `${ready} бараа бэлэн${left > 0 ? `, ${left} барааг шалгана` : ""}`}
          </p>
        </div>
        <ol ref={list} className="min-h-0 flex-1 overflow-y-auto border-t border-white/10">
          {items.map((text, i) => {
            const row = rows[i];
            return (
              <li
                key={i}
                className={`grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-white/10 px-6 py-3 text-[15px] leading-snug transition-colors duration-500 ${
                  i === current ? "bg-white/10 text-white" : row ? "" : "text-[#7fae93]"
                }`}
              >
                <span className="tabular text-[13px] opacity-70">{i + 1}</span>
                <span className="line-clamp-2 break-words">{text}</span>
                {row && (
                  <span className={`tabular anim-land font-semibold ${row.state === "ready" ? "text-mint" : "text-amber"}`} style={{ animationDelay: `${(i % CHUNK) * 90}ms` }}>
                    {row.nat ? formatNatCode(row.nat) : formatCode(row.code)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="relative min-h-0 overflow-hidden">
        <div className="absolute inset-6 bottom-14">
          <Ring glow={glow} landed={rows.map((r) => ({ hs6: r.code, ok: r.state === "ready" }))} done={!running} />
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
            {glow.length > 0 ? <Rolling key={current} codes={glow} /> : <p className="tabular text-[clamp(2.25rem,5vw,4rem)] leading-none font-semibold">{`${rows.length} / ${items.length}`}</p>}
            <p className="mx-auto mt-3 line-clamp-3 min-h-12 max-w-[min(16rem,40vw)] text-[15px] leading-snug text-[#bfe0cc]">{items[current] ?? ""}</p>
          </div>
        </div>
        <p className="absolute inset-x-0 bottom-6 px-6 text-center text-[15px] text-[#a5cdb5]">
          {waitUntil ? <Waiting until={waitUntil} /> : running ? "БТКУС-ын 5,613 кодоос хамгийн тохирохыг хайж байна" : ""}
        </p>
        <button
          type="button"
          onClick={running ? onStop : onClose}
          className="absolute top-5 right-5 border border-white/30 px-4 py-2 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber"
        >
          {running ? "Зогсоох" : "Үр дүнг харах"}
        </button>
      </div>
    </section>
  );
}

const EMPTY: string[] = [];

/** The codes being compared, one after another. */
function Rolling({ codes }: { codes: string[] }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => v + 1), 110);
    return () => clearInterval(id);
  }, []);
  return (
    <p aria-hidden className="tabular text-[clamp(2.25rem,5vw,4rem)] leading-none font-semibold text-[#8fc4a6]">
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
