"use client";

import { useEffect } from "react";

/** Who was signed in when this document last looked; undefined before the first look. */
let last: string | null | undefined;

/**
 * Pages left behind stay in memory, so going back finds them as they were. They must not be there for the next person:
 * when someone signs out, or another person signs in, the document starts afresh.
 */
export function SameUser({ id }: { id: string | null }) {
  useEffect(() => {
    if (last && last !== id) window.location.reload();
    last = id;
  }, [id]);
  return null;
}
