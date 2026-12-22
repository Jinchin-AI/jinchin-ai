"use client";

import { useState } from "react";
import { OWN_WORK } from "@/lib/roles";

/** The workspaces a staff member can open: every client, the brokerage's own work, or one client company. */
export type Workspaces = { clients: { id: string; name: string }[]; current: string };

const COOKIE = "jinchin_ws";

/** Next to the product name: whose work is open. Switching reloads, so every list shows that workspace. */
export function WorkspaceSwitch({ ws }: { ws: Workspaces }) {
  // The pick shows at once and stays while the page reloads; it used to snap back to the open workspace.
  const [picked, setPicked] = useState(ws.current);
  const switching = picked !== ws.current;
  return (
    <label className="relative flex min-w-0 items-center max-sm:flex-1">
      <span className="sr-only">Ажлын орчин</span>
      {/* autoComplete off: Firefox would otherwise put back the old choice after the reload. */}
      <select
        autoComplete="off"
        value={picked}
        disabled={switching}
        aria-busy={switching}
        onChange={(e) => {
          const next = e.target.value;
          setPicked(next);
          document.cookie = `${COOKIE}=${encodeURIComponent(next)}; path=/; max-age=${180 * 24 * 3600}; samesite=lax`;
          location.reload();
        }}
        className="w-full max-w-[13rem] min-w-0 cursor-pointer appearance-none truncate rounded-full bg-ink/[0.05] py-1.5 pr-8 pl-3 text-sm font-medium outline-offset-2 transition-opacity hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60"
      >
        <option value="all">Бүх харилцагч</option>
        <option value="own">{OWN_WORK}</option>
        {ws.clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-2.5 size-3.5 text-ink/60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="m7 10 5 5 5-5" />
      </svg>
    </label>
  );
}
