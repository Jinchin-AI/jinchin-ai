import { useEffect, useRef } from "react";

export type Landed = { hs6: string; ok: boolean };

const DEPTH = 15; // codes on one spoke

/** One point per 6-digit code in tariff order, with a gap between chapters. */
function layout(codes: string[]) {
  const at: [number, number][] = [];
  let spoke = 0;
  let deep = 0;
  codes.forEach((c, i) => {
    if (i > 0 && c.slice(0, 2) !== codes[i - 1].slice(0, 2)) {
      spoke += deep > 0 ? 2 : 1;
      deep = 0;
    }
    at.push([spoke, deep]);
    if (++deep === DEPTH) {
      deep = 0;
      spoke++;
    }
  });
  return { at, spokes: spoke + 2, index: new Map(codes.map((c, i) => [c, i])) };
}

/** The whole tariff as a ring. `glow`: the codes being compared now. `landed`: the codes decided so far. */
export function Ring({ glow, landed, done }: { glow: string[]; landed: Landed[]; done: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ glow, landed, done });

  useEffect(() => {
    live.current = { glow, landed, done };
  }, [glow, landed, done]);

  useEffect(() => {
    const cv = canvas.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let stopped = false;
    let W = 0;
    let H = 0;
    const size = () => {
      const d = Math.min(devicePixelRatio || 1, 2);
      W = cv.clientWidth;
      H = cv.clientHeight;
      cv.width = W * d;
      cv.height = H * d;
      g.setTransform(d, 0, 0, d, 0, 0);
    };
    const watch = new ResizeObserver(size);
    watch.observe(cv);
    size();
    // The page's own colours, so the ring follows the light and dark themes.
    let ink = "";
    let brand = "";
    let warn = "";
    let readAt = -1e9;
    const colours = (now: number) => {
      if (now - readAt < 400) return;
      readAt = now;
      const css = getComputedStyle(cv);
      ink = css.getPropertyValue("--ink");
      brand = css.getPropertyValue("--brand");
      warn = css.getPropertyValue("--warn");
    };

    import("@/lib/tariff-codes").then(({ CODES }) => {
      if (stopped) return;
      const { at, spokes, index } = layout(CODES);
      const heat = new Float32Array(CODES.length);
      const settled = new Map<number, { ok: boolean; since: number }>();
      let seen: string[] = [];
      let shown = 0;
      let prev = performance.now();
      const t0 = prev;

      const frame = (now: number) => {
        const { glow: compare, landed: codes, done: over } = live.current;
        const fade = Math.pow(0.972, Math.min(60, now - prev) / 16.7);
        prev = now;
        colours(now);
        if (compare !== seen) {
          seen = compare;
          for (const c of compare) if (index.has(c)) heat[index.get(c)!] = 1;
        }
        for (; shown < codes.length; shown++) {
          const i = index.get(codes[shown].hs6);
          if (i !== undefined) settled.set(i, { ok: codes[shown].ok, since: now });
        }
        const t = now - t0;
        const R = Math.min(W, H) * 0.47;
        const turn = calm ? 0 : now * 0.000018;
        const enter = calm ? 1 : Math.min(1, t / 1200);
        const wave = calm || over ? -9 : ((t / 3600) % 1) * 1.25 - 0.1;
        g.clearRect(0, 0, W, H);
        for (let i = 0; i < CODES.length; i++) {
          const [spoke, deep] = at[i];
          const part = spoke / spokes;
          if (part > enter) continue;
          const a = part * Math.PI * 2 - Math.PI / 2 + turn;
          const q = R * (0.63 + (0.37 * deep) / (DEPTH - 1));
          const x = W / 2 + Math.cos(a) * q;
          const y = H / 2 + Math.sin(a) * q;
          const end = settled.get(i);
          const h = heat[i];
          if (end || h > 0.02) {
            const fresh = end && !calm ? Math.max(0, 1 - (now - end.since) / 900) : 0;
            g.fillStyle = end && !end.ok ? warn : brand;
            const r = end ? 5 + fresh * 9 : 3.6;
            const light = end ? 1 : h;
            g.globalAlpha = light * 0.14;
            g.beginPath();
            g.arc(x, y, r * 3, 0, 7);
            g.fill();
            g.globalAlpha = light * (end ? 1 - fresh * 0.3 : 1);
            g.beginPath();
            g.arc(x, y, r, 0, 7);
            g.fill();
            if (!end) {
              g.globalAlpha = h * 0.55;
              g.strokeStyle = brand;
              g.lineWidth = 0.8;
              g.beginPath();
              g.moveTo(x, y);
              g.lineTo(x + (W / 2 - x) * 0.38, y + (H / 2 - y) * 0.38);
              g.stroke();
              heat[i] *= fade;
            }
          } else {
            const w = Math.max(0, 1 - Math.abs(part - wave) * 9);
            g.globalAlpha = 0.28 + w * 0.6;
            g.fillStyle = w > 0.3 ? brand : ink;
            g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
          }
        }
        g.globalAlpha = 1;
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />;
}
