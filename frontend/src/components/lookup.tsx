"use client";

import { useRef, useState } from "react";
import { ApiError, classify, type ClassifyResult } from "@/lib/api";
import { ResultCard } from "./result-card";
import { AlertIcon } from "./icons";

const EXAMPLES = [
  "Men's cotton knit T-shirt, short sleeve",
  'Laptop computer 15.6", 1.8 kg',
  "Портланд цемент, 50 кг уут",
  "Front brake pads for passenger cars",
];

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: ClassifyResult; key: number }
  | { status: "error"; error: ApiError };

export function Lookup() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);

  async function run(text: string) {
    const q = text.trim();
    if (!q || state.status === "loading") return;
    setQuery(q);
    setState({ status: "loading" });
    try {
      const result = await classify(q);
      setState({ status: "done", result, key: Date.now() });
    } catch (e) {
      setState({ status: "error", error: e instanceof ApiError ? e : new ApiError(String(e), "server") });
    }
  }

  function reset() {
    setQuery("");
    setState({ status: "idle" });
    inputRef.current?.focus();
  }

  return (
    <div className="flex w-full max-w-[880px] flex-col gap-5">
      <h1 className="text-center text-[32px] font-bold">Нэг барааны код</h1>

      <form
        role="search"
        className="flex items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(query);
        }}
      >
        <label htmlFor="item" className="sr-only">
          Барааны тайлбар (англи эсвэл монгол)
        </label>
        <input
          id="item"
          ref={inputRef}
          autoFocus
          maxLength={1000}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Барааны тайлбар, жишээ нь: эрэгтэй хөвөн сүлжмэл футболк"
          className="min-w-0 flex-1 rounded-full border border-ink/20 bg-white px-[18px] py-[14px] text-[15px] placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
        />
        <button
          type="submit"
          disabled={!query.trim() || state.status === "loading"}
          className="rounded-full bg-brand px-[22px] py-[11px] text-sm font-semibold text-white outline-offset-2 hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          Код олох
        </button>
      </form>

      <div aria-live="polite" className="contents">
        {state.status === "idle" && (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-ink/[0.03] px-8 py-10 text-center">
            <p className="text-[15px] text-ink/75">
              Нэхэмжлэх дээрх барааны тайлбарыг англи эсвэл монголоор бичнэ. Материал, зориулалт, хийцийг нэмэх тусам
              үр дүн сайжирна.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => run(ex)}
                  className="rounded-full border border-ink/20 bg-white px-3.5 py-1.5 text-sm text-ink/75 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {state.status === "loading" && <LoadingCard />}

        {state.status === "error" && <ErrorCard error={state.error} onRetry={() => run(query)} />}

        {state.status === "done" && (
          <ResultCard
            key={state.key}
            result={state.result}
            onNewSearch={reset}
            onClarify={(answer) => run(`${state.result.description} (${answer})`)}
          />
        )}
      </div>

      <p className="text-center text-[13px] text-ink/70">
        AI санал болгоно — эцсийн шийдвэрийг зуучлагч гаргана. 8 оронтой код gaali.mn-ээс; татварын хувь хэмжээ харуулахгүй.
      </p>
    </div>
  );
}

function LoadingCard() {
  const stages = [
    "1. Хэл таних & гаалийн нэр томьёонд хөрвүүлэх",
    "2. 5,613 БТКУС кодоос топ 15 шүүх (e5_jinchin_ft_v2)",
    "3. gaali.mn бүлгийн тайлбар & GIR 1–6 дүрмээр шийдэх",
  ];
  return (
    <div role="status" className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-5 md:p-8">
      <p className="text-sm font-semibold text-brand">Жинчин AI агент ажиллаж байна…</p>
      <ol className="flex flex-col gap-1.5 text-sm text-ink/70">
        {stages.map((s) => (
          <li key={s} className="flex items-center gap-2">
            <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden />
            {s}
          </li>
        ))}
      </ol>
      <div className="h-[52px] w-56 max-w-full animate-pulse rounded-xl bg-ink/[0.07]" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-28 animate-pulse rounded-2xl bg-white" />
        <div className="h-28 animate-pulse rounded-2xl bg-white" />
      </div>
    </div>
  );
}

function ErrorCard({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-3xl bg-warn/[0.06] p-5 md:p-8">
      <p className="flex items-center gap-2 font-semibold text-warn">
        <AlertIcon className="size-4" />
        {error.kind === "invalid" ? "Тайлбар буруу байна" : "Код олж чадсангүй"}
      </p>
      <p className="text-[15px]">{error.message}</p>
      {error.kind === "offline" && (
        <p className="text-sm text-ink/75">
          Сервер унтсан байвал асахад хагас минут орчим болно. Дахин оролдоно уу. Local backend ашиглаж байгаа бол repo-ийн үндсэн хавтаснаас{" "}
          <code className="rounded bg-white px-1.5 py-0.5 text-[13px]">python -m uvicorn backend.app:app --port 8000</code>
        </p>
      )}
      {error.kind !== "invalid" && (
        <button
          type="button"
          onClick={onRetry}
          className="self-start rounded-full border border-ink/20 bg-white px-[22px] py-[11px] text-sm font-semibold hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
        >
          Дахин оролдох
        </button>
      )}
    </div>
  );
}
