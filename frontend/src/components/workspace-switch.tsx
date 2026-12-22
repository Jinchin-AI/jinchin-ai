"use client";

/** The workspaces a staff member can open: every client, the brokerage's own work, or one client company. */
export type Workspaces = { clients: { id: string; name: string }[]; current: string };

const COOKIE = "jinchin_ws";

/** Next to the product name: whose work is open. Switching reloads, so every list shows that workspace. */
export function WorkspaceSwitch({ ws }: { ws: Workspaces }) {
  return (
    <label className="relative flex min-w-0 items-center">
      <span className="sr-only">Ажлын орчин</span>
      <select
        value={ws.current}
        onChange={(e) => {
          document.cookie = `${COOKIE}=${encodeURIComponent(e.target.value)}; path=/; max-age=${180 * 24 * 3600}; samesite=lax`;
          location.reload();
        }}
        className="max-w-[13rem] cursor-pointer appearance-none truncate rounded-full bg-ink/[0.05] py-1.5 pr-8 pl-3 text-sm font-medium outline-offset-2 hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand"
      >
        <option value="all">Бүх харилцагч</option>
        <option value="own">Өөрийн ажил</option>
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
