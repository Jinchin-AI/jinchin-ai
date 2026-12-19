import { AgentStages } from "../agent-stages";
import { StatusChip } from "./status";

/** A product that has no result yet: being classified (`active`), waiting its turn, or left out. */
export function PendingRow({ number, desc, active, running }: { number: number; desc: string; active: boolean; running: boolean }) {
  return (
    <tr className="border-b border-ink/10 align-top last:border-b-0">
      <td className="tabular px-4 py-3 text-ink/45 max-sm:row-span-2 max-sm:px-3">{number}</td>
      <td className="px-2 py-3">
        <p className={`text-[15px] leading-snug ${active ? "font-medium text-ink/85" : "text-ink/45"}`}>{desc}</p>
        <div className="mt-1.5">
          {active ? <AgentStages text={desc} /> : <span className={`text-xs ${running ? "text-ink/40" : "font-semibold text-warn"}`}>{running ? "Дараалалд" : "Ангилаагүй"}</span>}
        </div>
      </td>
      <td className="px-2 py-3 max-sm:col-start-2 max-sm:row-start-2 max-sm:pt-0">
        {active && <span className="inline-block h-5 w-28 animate-pulse rounded-full bg-ink/10" aria-hidden />}
      </td>
      <td className="hidden px-2 py-3 md:table-cell">{active && <StatusChip state="pending" />}</td>
      <td />
    </tr>
  );
}
