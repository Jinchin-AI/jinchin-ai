import { useState } from "react";
import type { AgentStep } from "@/lib/api";
import { FLAG_HINT, FLAG_LABEL, unitBy, unitLabel } from "@/lib/border";
import { rowOrigin } from "@/lib/cost";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { percent } from "@/lib/money";
import { preferences } from "@/lib/origin";
import { codeFlags, declQuantity, natsFor, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { CodeInput, TypeOption } from "../code-input";

const TOOL_LABEL: Record<string, string> = {
  translate: "Орчуулга",
  wording: "Тарифын нэршил",
  search_btkus: "Хайлт",
  gaali_notes: "gaali.mn-ийн тайлбар",
  lookup_heading: "Зүйлийн жагсаалт",
  re_search: "Дахин хайлт",
  gir_decide: "Сонгосон код",
};

export function stepOf(raw: AgentStep): { tool?: string; summary: string } {
  return typeof raw === "string" ? { summary: raw } : raw;
}

/** "Хайлт: 5,613 кодоос ойролцоо 18 код шүүсэн" */
export function stepText(raw: AgentStep): string {
  const s = stepOf(raw);
  return s.tool ? `${TOOL_LABEL[s.tool] ?? s.tool}: ${s.summary}` : s.summary;
}

/** Border paperwork for the chosen code, and the quantity in the unit the declaration needs. */
export function Border({ r, i, onQty }: { r: Row; i: number; onQty: (v: string) => void }) {
  const flags = codeFlags(r.result, r.code, r.nat);
  const origin = rowOrigin(r);
  const deals = origin ? preferences(r.nat ?? natsFor(r.result, r.code)[0]?.code ?? "", origin) : [];
  const q = declQuantity(r);
  const invoiceQty = [r.line?.qty, r.line?.unit].filter(Boolean).join(" ");
  const ask = q.unit && invoiceQty && (q.needsInput || r.declQty !== undefined);
  if (!flags.length && !deals.length && !ask) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      {(flags.length > 0 || deals.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {flags.map((f) => (
            <span key={f} title={FLAG_HINT[f]} className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-semibold text-ink/75">
              {FLAG_LABEL[f]}
            </span>
          ))}
          {deals.map((d) => (
            <span
              key={d.kind}
              title={`Гарал үүслийн гэрчилгээтэй бол гаалийн татвар ${percent(d.rate)}`}
              className="tabular rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand"
            >
              {d.name} {percent(d.rate)}
            </span>
          ))}
        </div>
      )}
      {ask && (
        <label className="flex flex-wrap items-center gap-1.5 text-xs text-ink/65">
          <span>
            {invoiceQty} → {unitLabel(q.unit)}:
          </span>
          <input
            inputMode="decimal"
            value={r.declQty ?? ""}
            onChange={(e) => onQty(e.target.value)}
            aria-label={`${i + 1}-р барааны тоо хэмжээ, ${unitBy(q.unit)}`}
            placeholder="тоо"
            className={`tabular w-20 rounded-md border bg-paper px-2 py-0.5 text-xs text-ink focus:border-brand focus:outline-2 focus:outline-brand/25 ${
              r.declQty ? "border-ink/20" : "border-warn/50"
            }`}
          />
        </label>
      )}
    </div>
  );
}

export function CodePicker({ r, i, onCode, onTyped }: { r: Row; i: number; onCode: (hs6: string) => void; onTyped: (c: TypedCode) => void }) {
  const [typing, setTyping] = useState(false);
  if (typing) return <CodeInput label={`${i + 1}-р барааны код бичих`} onCode={onTyped} onCancel={() => setTyping(false)} />;
  return (
    <label className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-ink/70">
      <span>Өөр код:</span>
      <select
        aria-label={`${i + 1}-р барааны код солих`}
        value={r.code}
        onChange={(e) => (e.target.value ? onCode(e.target.value) : setTyping(true))}
        className="tabular w-[280px] max-w-full truncate rounded-lg border border-ink/20 bg-paper px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
      >
        {r.result.candidates.map((c) => (
          <option key={c.hs6} value={c.hs6}>
            {formatCode(c.hs6)} — {leafText(c.text_mn || c.text).slice(0, 50)}
          </option>
        ))}
        <TypeOption />
      </select>
    </label>
  );
}

/** Change an 8-digit code that was already picked. Hidden when there is nothing to choose. */
export function NatPicker({ r, i, onNat }: { r: Row; i: number; onNat: (code: string) => void }) {
  const nats = natsFor(r.result, r.code);
  if (nats.length < 2) return null;
  return (
    <label className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-ink/70">
      <span>8 оронтой код:</span>
      <select
        aria-label={`${i + 1}-р барааны 8 оронтой код`}
        value={r.nat ?? ""}
        onChange={(e) => onNat(e.target.value)}
        className="tabular w-[280px] max-w-full truncate rounded-lg border border-ink/20 bg-paper px-2 py-1 text-sm focus:border-brand focus:outline-2 focus:outline-brand/25"
      >
        {!r.nat && <option value="">Сонгоно уу</option>}
        {nats.map((n) => (
          <option key={n.code} value={n.code}>
            {formatNatCode(n.code)} — {n.mn.slice(0, 50)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Why({ row }: { row: Row }) {
  const r = row.result;
  const cand = r.candidates.find((c) => c.hs6 === row.code);
  const path = codePath(row.code, cand?.text_mn || cand?.text || r.code_text);
  const nats = natsFor(r, row.code);
  return (
    <div className="flex flex-col gap-2 text-sm text-ink/80">
      {row.fromMemory && !row.edited && (
        <p className="font-medium text-brand">Энэ бараанд өмнө {formatCode(row.code)} кодыг баталсан. AI ч мөн ижил кодыг санал болгосон.</p>
      )}
      <p>{row.edited ? `AI-ийн санал болгосон ${formatCode(r.code)} кодын оронд гараар сонгосон.` : r.reason}</p>
      <p className="text-xs text-ink/60">{path.map((s) => `${s.level} ${s.code}: ${s.text}`).join(" › ")}</p>
      <p className="text-xs text-ink/60">
        {r.gir_rule && `Ангиллын дүрэм: ${r.gir_rule}`}
        {r.confidence != null && ` · Тохирох магадлал ${Math.round(r.confidence * 100)}%`}
        {nats[0] && (
          <>
            {" · "}
            <a href={gaaliUrl(nats[0].gaali_id)} target="_blank" rel="noreferrer" className="text-brand hover:underline">
              gaali.mn дээр харах ↗
            </a>
          </>
        )}
      </p>
      {r.steps && r.steps.length > 0 && (
        <ol className="flex flex-wrap gap-x-3 gap-y-1 border-t border-ink/10 pt-2 text-xs text-ink/65">
          {r.steps.map((s, k) => (
            <li key={k}>
              {k + 1}. {stepText(s)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
