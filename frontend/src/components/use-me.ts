"use client";

import { useEffect, useState } from "react";
import type { Role } from "@/lib/roles";

export type Me = {
  id: string;
  name: string;
  role: Role;
  companyName: string;
  /** A client user's company. */
  clientName?: string | null;
  /** The open workspace; name is the client company's when one is open. */
  workspace?: { kind: "all" | "own" | "client"; name: string | null };
};

// Shared by components that mount together; short-lived, since signing in as someone else does not reload the page.
let cached: { at: number; me: Promise<Me | null> } | null = null;

export function fetchMe(): Promise<Me | null> {
  if (!cached || Date.now() - cached.at > 10_000) {
    cached = {
      at: Date.now(),
      me: fetch("/api/me", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
        .catch(() => null),
    };
  }
  return cached.me;
}

/** The signed-in user; undefined while loading. */
export function useMe(): Me | null | undefined {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchMe().then((m) => live && setMe(m));
    return () => {
      live = false;
    };
  }, []);
  return me;
}
