import { useState } from "react";
import { findCode, type TypedCode } from "@/lib/typed-code";

/** The last choice in a code list: opens the box below. */
export const TypeOption = () => <option value="">Өөр код бичих…</option>;

/** For a code the AI did not suggest. */
export function CodeInput({ label, onCode, onCancel }: { label: string; onCode: (c: TypedCode) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const found = await findCode(text);
    setBusy(false);
    if (typeof found === "string") setError(found);
    else onCode(found);
  }

  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2 text-sm">
      <input
        autoFocus
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            // The field may stand inside a larger form.
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") onCancel();
        }}
        placeholder="0000.00.00"
        aria-label={label}
        className="tabular w-28 rounded-lg border border-ink/20 bg-paper px-2 py-1 text-ink placeholder:text-ink/65 focus:border-brand focus:outline-2 focus:outline-brand/25"
      />
      <button
        type="button"
        onClick={submit}
        disabled={busy || !text.trim()}
        className="rounded-full border border-brand/40 bg-paper px-3 py-1 font-semibold text-brand hover:bg-brand hover:text-on-brand disabled:opacity-50"
      >
        Сонгох
      </button>
      <button type="button" onClick={onCancel} className="text-ink/65 underline-offset-4 hover:underline">
        Болих
      </button>
      {error && (
        <span role="alert" className="text-warn">
          {error}
        </span>
      )}
    </span>
  );
}
