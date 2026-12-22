"use client";
import type { ReactNode } from "react";

/** Leans towards the mouse, and lets go when it leaves. Touch and "reduce motion" leave it alone. */
export function Magnetic({ children, pull = 0.28 }: { children: ReactNode; pull?: number }) {
  return (
    <div
      className="transition-transform duration-500 ease-[var(--ease-out)] motion-reduce:transform-none!"
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const el = e.currentTarget;
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * pull}px, ${(e.clientY - r.top - r.height / 2) * pull}px)`;
      }}
      onPointerLeave={(e) => (e.currentTarget.style.transform = "")}
    >
      {children}
    </div>
  );
}

/** A card that tilts a few degrees under the mouse, with a light that follows it. */
export function Tilt({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <li
        data-card
        className={`group relative flex flex-col gap-8 overflow-hidden rounded-[24px] bg-paper p-6 ring-1 ring-line transition-transform duration-500 ease-[var(--ease-out)] motion-reduce:transform-none! sm:p-8 ${className}`}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const el = e.currentTarget;
          const r = el.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          el.style.transform = `perspective(1100px) rotateX(${(0.5 - y) * 3}deg) rotateY(${(x - 0.5) * 3}deg)`;
          el.style.setProperty("--x", `${x * 100}%`);
          el.style.setProperty("--y", `${y * 100}%`);
        }}
        onPointerLeave={(e) => (e.currentTarget.style.transform = "")}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_circle_at_var(--x,50%)_var(--y,0%),var(--glow),transparent)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
        {children}
    </li>
  );
}
