"use client";

import { useRef, useState } from "react";
import { ApiError, canRetry, classify, errorText, type ClassifyResult } from "@/lib/api";
import { codeLabel, reclassify, type ClarifyStep } from "@/lib/clarify";
import { natFromLine, natOf } from "@/lib/rows";
import { AgentStages } from "./agent-stages";
import type { ClarifyFailure } from "./clarify-steps";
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
  | {
      status: "done";
      result: ClassifyResult;
      key: number;
      /** What the user searched for, without the answers. */
      source: string;
      steps: ClarifyStep[];
      answering: string | null;
      failure: ClarifyFailure | null;
    }
  | { status: "error"; error: ApiError };

export function Lookup() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);

  /** The latest request. An older one that answers late is ignored. */
  const latest = useRef(0);
  /** The result whose question is being answered: a ref, because a second click can come before the buttons update. */
  const answeringKey = useRef<number | null>(null);

  async function run(text: string) {
    const q = text.trim();
    if (!q || state.status === "loading") return;
    const id = ++latest.current;
    setQuery(q);
    setState({ status: "loading" });
    try {
      const result = await classify(q);
      if (id === latest.current) setState({ status: "done", result, key: id, source: q, steps: [], answering: null, failure: null });
    } catch (e) {
      if (id === latest.current) setState({ status: "error", error: e instanceof ApiError ? e : new ApiError(errorText(e), "server") });
    }
  }

  /** Answer the AI's question. The current result stays on screen until the new one is ready. */
  async function clarify(answer: string, nat: string | null) {
    if (state.status !== "done" || answeringKey.current === state.key) return;
    answeringKey.current = state.key;
    const { result, source, steps } = state;
    const question = result.clarifying_question ?? "";
    const id = ++latest.current;
    setState({ ...state, answering: answer, failure: null });
    try {
      const next = await reclassify(source, steps, question, answer);
      if (id !== latest.current) return;
      const nextNat = natOf(next, next.code, natFromLine(next, next.code)?.code);
      const step = { question, answer, from: codeLabel(result, result.code, nat), to: codeLabel(next, next.code, nextNat) };
      setState({ status: "done", result: next, key: id, source, steps: [...steps, step], answering: null, failure: null });
    } catch (e) {
      if (id !== latest.current) return;
      answeringKey.current = null;
      setState({ ...state, answering: null, failure: { answer, message: errorText(e), canRetry: canRetry(e) } });
    }
  }

  function reset() {
    latest.current++;
    setQuery("");
    setState({ status: "idle" });
    inputRef.current?.focus();
  }

  return (
    <div className="flex w-full max-w-[880px] flex-col gap-5">
      <h1 className="text-center text-[32px] font-bold">Нэг барааны код</h1>

      <form
        role="search"
        className="flex flex-col gap-3 sm:flex-row sm:items-center"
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
          className="w-full min-w-0 rounded-full border sm:flex-1 border-ink/20 bg-paper px-[18px] py-[14px] text-[15px] placeholder:text-ink/45 focus:border-brand focus:outline-2 focus:outline-brand/25"
        />
        <button
          type="submit"
          disabled={!query.trim() || state.status === "loading"}
          className="rounded-full bg-brand px-[22px] py-[11px] text-sm font-semibold text-on-brand outline-offset-2 hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          Код олох
        </button>
      </form>

      <div aria-live="polite" className="contents">
        {state.status === "idle" && (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-ink/[0.03] px-8 py-10 text-center">
            <p className="text-[15px] text-ink/75">
              Барааны нэр, тайлбарыг монгол эсвэл англи хэлээр бичнэ үү. Материал, хийц, зориулалтыг тодорхой бичих тусам код оновчтой гарна.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => run(ex)}
                  className="rounded-full border border-ink/20 bg-paper px-3.5 py-1.5 text-sm text-ink/75 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {state.status === "loading" && <LoadingCard text={query} />}

        {state.status === "error" && <ErrorCard error={state.error} onRetry={() => run(query)} />}

        {state.status === "done" && (
          <ResultCard
            key={state.key}
            result={state.result}
            onNewSearch={reset}
            onClarify={clarify}
            steps={state.steps}
            answering={state.answering}
            failure={state.failure}
          />
        )}
      </div>

      <p className="text-center text-[13px] text-ink/70">
        Санал болгосон 8 оронтой код gaali.mn-ийн БТКУС жагсаалтад тулгуурлана. Мэдүүлэгт оруулахын өмнө заавал нягтална уу.
      </p>
    </div>
  );
}

function LoadingCard({ text }: { text: string }) {
  return (
    <div role="status" className="flex flex-col gap-4 rounded-3xl bg-ink/[0.03] p-5 md:p-8">
      <p className="text-sm font-semibold text-brand">Ангилж байна…</p>
      <AgentStages text={text} layout="list" stepMs={700} />
      <div className="h-[52px] w-56 max-w-full animate-pulse rounded-xl bg-ink/[0.07]" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-28 animate-pulse rounded-2xl bg-paper" />
        <div className="h-28 animate-pulse rounded-2xl bg-paper" />
      </div>
    </div>
  );
}

function ErrorCard({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-3xl bg-warn/[0.06] p-5 md:p-8">
      <p className="flex items-center gap-2 font-semibold text-warn">
        <AlertIcon className="size-4" />
        {error.status === 422 ? "Тайлбар буруу байна" : "Код олж чадсангүй"}
      </p>
      <p className="text-[15px]">{error.message}</p>
      {error.kind === "offline" && error.status && (
        <p className="text-sm text-ink/75">
          Сервер түр амралтын горимд байж магадгүй. 15–30 секундийн дараа дахин оролдоно уу.
        </p>
      )}
      {canRetry(error) && (
        <button
          type="button"
          onClick={onRetry}
          className="self-start rounded-full border border-ink/20 bg-paper px-[22px] py-[11px] text-sm font-semibold hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
        >
          Дахин оролдох
        </button>
      )}
    </div>
  );
}
