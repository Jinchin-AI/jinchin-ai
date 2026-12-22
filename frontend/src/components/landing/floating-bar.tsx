"use client";
import { useEffect, useRef } from "react";

/** Tells the top bar that the page has moved, so it turns from clear to glass (.site-bar in globals.css). */
export function FloatingBar() {
  const top = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!top.current) return;
    const root = document.documentElement;
    const watch = new IntersectionObserver(([e]) => root.toggleAttribute("data-scrolled", !e.isIntersecting));
    watch.observe(top.current);
    return () => {
      watch.disconnect();
      root.removeAttribute("data-scrolled");
    };
  }, []);
  return <span ref={top} aria-hidden className="absolute top-0 h-6 w-px" />;
}
