"use client";

import { mnt } from "@/lib/money";
import type { Issue, IssueKind, Readiness } from "@/lib/readiness";
import { AlertIcon, CheckIcon } from "../icons";

export type IssueAction = { label: string; run: () => void };

const chip = "max-w-full truncate rounded-full border border-ink/15 px-2.5 py-1 text-xs";

function IssueItem({ issue, onOpen, action }: { issue: Issue; onOpen: (i: number) => void; action?: IssueAction }) {
  return (
    <li className="flex flex-col gap-2 border-t border-ink/10 pt-3 first:border-t-0 first:pt-0">
      <p className="text-[13px]">
        <span className={`font-semibold ${issue.blocking ? "text-warn" : ""}`}>{issue.title}</span>
        <span className="tabular text-ink/60"> · {issue.items.length} бараа</span>
        {issue.kind === "certificate" && (issue.saves ?? 0) >= 1 && (
          <span className="font-semibold text-brand"> · {mnt(issue.saves ?? 0)} хэмнэнэ</span>
        )}
        <span className="block text-xs text-ink/65">{issue.fix}</span>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {issue.items.map((x, k) =>
          x.index === null ? (
            <span key={`line-${k}`} className={`${chip} text-ink/70`}>
              {x.name}
            </span>
          ) : (
            <button
              key={x.index}
              type="button"
              onClick={() => onOpen(x.index as number)}
              className={`${chip} hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand`}
            >
              {x.name}
            </button>
          ),
        )}
        {action && (
          <button type="button" onClick={action.run} className="rounded-full bg-brand px-3 py-1 text-xs font-semibold text-on-brand hover:bg-brand-strong">
            {action.label}
          </button>
        )}
      </div>
    </li>
  );
}

/** Can the shipment cross the border: what stops products, and what papers to prepare. */
export function ReadinessPanel({ r, onOpen, actions = {} }: {
  r: Readiness;
  onOpen: (i: number) => void;
  /** A button that solves the issue, next to its products. */
  actions?: Partial<Record<IssueKind, IssueAction>>;
}) {
  const blockers = r.issues.filter((i) => i.blocking);
  const papers = r.issues.filter((i) => !i.blocking);
  const all = r.total > 0 && r.ready === r.total;
  return (
    <section aria-label="Хил давахад бэлэн үү" className="flex flex-col gap-4 rounded-2xl bg-paper p-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
          <h3 className="text-sm font-bold">Хил давахад бэлэн үү?</h3>
          <p className="flex items-center gap-2 text-[15px]">
            {all ? <CheckIcon className="size-4 text-brand" /> : <AlertIcon className="size-4 text-warn" />}
            <span>
              <span className="tabular text-xl font-bold">
                {r.ready} / {r.total}
              </span>{" "}
              {all ? "бараа бүгд мэдүүлэхэд бэлэн" : "бараа мэдүүлэхэд бэлэн"}
            </span>
          </p>
          <span className="relative block h-2 w-full max-w-md overflow-hidden rounded-full bg-ink/[0.07]" aria-hidden>
            <span className="absolute inset-y-0 left-0 rounded-r-[4px] bg-brand" style={{ width: `${r.total ? (r.ready / r.total) * 100 : 0}%` }} />
          </span>
        </div>
      </div>

      {(blockers.length > 0 || papers.length > 0) && (
        <div className="grid gap-5 md:grid-cols-2">
          {blockers.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-xs font-medium text-ink/65">Шийдэх ({blockers.length})</p>
              <ul className="flex flex-col gap-3">
                {blockers.map((i) => (
                  <IssueItem key={i.kind} issue={i} onOpen={onOpen} action={actions[i.kind]} />
                ))}
              </ul>
            </div>
          )}
          {papers.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-xs font-medium text-ink/65">Урьдчилан бэлдэх ({papers.length})</p>
              <ul className="flex flex-col gap-3">
                {papers.map((i) => (
                  <IssueItem key={i.kind} issue={i} onOpen={onOpen} action={actions[i.kind]} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
