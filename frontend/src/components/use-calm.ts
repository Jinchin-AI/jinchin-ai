"use client";
// Whether the person asked their computer for less motion. CSS animations stop by themselves (globals.css);
// anything moved by a timer has to ask here.
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
function subscribe(onChange: () => void) {
  const m = matchMedia(QUERY);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}
export const useCalm = () => useSyncExternalStore(subscribe, () => matchMedia(QUERY).matches, () => false);
