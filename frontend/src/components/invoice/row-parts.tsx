import { useState } from "react";
import type { AgentStep } from "@/lib/api";
import { FLAG_HINT, FLAG_LABEL, unitBy, unitLabel } from "@/lib/border";
import { rowOrigin } from "@/lib/cost";
import { STEP_LABEL, stepOf } from "@/lib/decision-map";
import { codePath, formatCode, formatNatCode, gaaliUrl, leafText } from "@/lib/hs";
import { percent } from "@/lib/money";
import { kgText, netAboveGross, qtyDiff, weightsOf } from "@/lib/packing";
import { preferences } from "@/lib/origin";
import { codeFlags, declQuantity, natsFor, type Row } from "@/lib/rows";
import type { TypedCode } from "@/lib/typed-code";
import { CodeInput, TypeOption } from "../code-input";

/** "Хайлт: 5,613 кодоос ойролцоо 18 код шүүсэн" */
export function stepText(raw: AgentStep): string {
  const s = stepOf(raw);
  return s.tool ? `${STEP_LABEL[s.tool] ?? s.tool}: ${s.summary}` : s.summary;
}

/** What customs asks for this code, and the lower duty a certificate of origin would give. */
export function Flags({ r }: { r: Row }) {
  const flags = codeFlags(r.result, r.code, r.nat);
  const origin = rowOrigin(r);
  const deals = origin ? preferences(r.nat ?? natsFor(r.result, r.code)[0]?.code ?? "", origin) : [];
  if (!flags.length && !deals.length) return null;
  return (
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
          className="tabular rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand-strong"
        >
          {d.name} {percent(d.rate)}
        </span>
      ))}
    </div>
  );
}

/** The quantity in the unit the declaration needs, when the invoice counts in another one. */
export function Quantity({ r, i, onQty }: { r: Row; i: number; onQty: (v: string) => void }) {
  const q = declQuantity(r);
  const invoiceQty = [r.line?.qty, r.line?.unit].filter(Boolean).join(" ");
  if (q.byWeight)
    return (
      <p className="mt-1.5 text-xs text-ink/65">
        Мэдүүлэх тоо: <span className="tabular">{kgText(Number(q.qty))}</span> кг, цэвэр жингээр
      </p>
    );
  if (!q.unit || !invoiceQty || !(q.needsInput || r.declQty !== undefined)) return null;
  return (
    <label className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink/65">
      {invoiceQty} =
      <input
        inputMode="decimal"
        value={r.declQty ?? ""}
        onChange={(e) => onQty(e.target.value)}
        aria-label={`${i + 1}-р барааны тоо хэмжээ, ${unitBy(q.unit)}`}
        placeholder="?"
        className={`tabular w-20 rounded-md border bg-paper px-2 py-0.5 text-xs text-ink focus:border-brand focus:outline-2 focus:outline-brand/25 ${
          r.declQty ? "border-ink/20" : "border-warn/50"
        }`}
      />
      {unitLabel(q.unit)}
    </label>
  );
}

/** Packages and weights from the packing list or the invoice, and where the list disagrees. */
export function PackFacts({ r }: { r: Row }) {
  const w = weightsOf(r);
  const diff = qtyDiff(r);
  if (!w && r.pack !== null) return null;
  const facts = w
    ? [w.packages != null && `${kgText(w.packages)} баглаа`, w.gross != null && `бохир ${kgText(w.gross)} кг`, w.net != null && `цэвэр ${kgText(w.net)} кг`]
    : [];
  return (
    <p className="tabular mt-0.5 text-xs text-ink/65">
      {facts.filter(Boolean).join(" · ")}
      {r.pack === null && <span className="block text-warn">Баглаа боодлын жагсаалтад алга</span>}
      {diff && (
        <span className="block text-warn">
          Жагсаалтад {kgText(diff.list)} {diff.unit ?? ""}, нэхэмжлэхэд {kgText(diff.invoice)}
        </span>
      )}
      {netAboveGross(w) && <span className="block text-warn">Цэвэр жин бохир жингээс их</span>}
    </p>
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
      <p className="text-xs text-ink/65">{path.map((s) => `${s.level} ${s.code}: ${s.text}`).join(" › ")}</p>
      <p className="text-xs text-ink/65">
        {r.gir_rule && `Ангиллын дүрэм: ${r.gir_rule}`}
        {r.confidence != null && ` · AI-ийн итгэл ${Math.round(r.confidence * 100)}%`}
        {nats[0] && (
          <>
            {" · "}
            <a href={gaaliUrl(nats[0].gaali_id)} target="_blank" rel="noreferrer" className="text-brand hover:underline">
              gaali.mn дээр харах ↗
            </a>
          </>
        )}
      </p>
    </div>
  );
}
