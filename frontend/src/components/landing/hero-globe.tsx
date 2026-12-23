"use client";
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { useTheme } from "../theme-toggle";
import type { GlobeConfig } from "../ui/globe";

const World = dynamic(() => import("../ui/globe").then((m) => m.World), { ssr: false });

// The settings of the original, in white and this site's greens.
const LIGHT: GlobeConfig = {
  pointSize: 4,
  globeColor: "#ffffff",
  showAtmosphere: true,
  atmosphereColor: "#30d158",
  atmosphereAltitude: 0.1,
  emissive: "#e4efe8",
  emissiveIntensity: 0.45,
  shininess: 0.9,
  polygonColor: "rgba(20,122,64,0.95)",
  highlight: { name: "Mongolia", color: "#30d158" },
  ambientLight: "#ffffff",
  directionalLeftLight: "#ffffff",
  directionalTopLight: "#ffffff",
  pointLight: "#ffffff",
  arcTime: 1200,
  arcLength: 0.9,
  arcGap: 3,
  rings: 1,
  maxRings: 3,
  initialPosition: { lat: 47.9184, lng: 106.9177 },
  autoRotate: true,
  autoRotateSpeed: 0.5,
};
/** At night: the same white ball in softer light, with a pale halo instead of a green one. */
const DARK: GlobeConfig = {
  ...LIGHT,
  globeColor: "#cfd6d2",
  atmosphereColor: "#dfe9e3",
  emissive: "#aab5af",
  emissiveIntensity: 0.25,
  polygonColor: "rgba(16,98,52,0.95)",
  highlight: { name: "Mongolia", color: "#3ddc6a" },
  arcColor: "#1fa851",
};
/** Beside a form (auth-shell.tsx), cut off by the corner: turned so that Mongolia is in the part that shows. */
const CLOSE = { initialPosition: { lat: 47, lng: 128 }, atmosphereAltitude: 0.07 };
const VIEWS = { front: { light: LIGHT, dark: DARK }, close: { light: { ...LIGHT, ...CLOSE }, dark: { ...DARK, ...CLOSE } } };
const colors = ["#1fb655", "#1a7f45", "#30d158"];
const HOME = { lat: 47.9184, lng: 106.9177 }; // Ulaanbaatar
// Where Mongolia's goods come from and go to, near and far mixed so the launches alternate.
const PLACES: [number, number][] = [
  [39.9042, 116.4074], // Beijing
  [55.7558, 37.6173], // Moscow
  [37.5665, 126.978], // Seoul
  [50.1109, 8.6821], // Frankfurt
  [43.6531, 111.9772], // Erenhot, across from Zamyn-Üüd
  [34.0522, -118.2437], // Los Angeles
  [35.6762, 139.6503], // Tokyo
  [25.2048, 55.2708], // Dubai
  [52.287, 104.305], // Irkutsk
  [51.5072, -0.1276], // London
  [31.2304, 121.4737], // Shanghai
  [41.0082, 28.9784], // Istanbul
  [39.3434, 117.3616], // Tianjin
  [40.7128, -74.006], // New York
  [51.1694, 71.4491], // Astana
  [1.3521, 103.8198], // Singapore
  [55.0084, 82.9357], // Novosibirsk
  [48.8566, 2.3522], // Paris
  [22.3193, 114.1694], // Hong Kong
  [-33.8688, 151.2093], // Sydney
  [43.1332, 131.9113], // Vladivostok
  [28.6139, 77.209], // Delhi
  [21.0278, 105.8342], // Hanoi
  [49.2827, -123.1207], // Vancouver
  [52.52, 13.405], // Berlin
  [13.7563, 100.5018], // Bangkok
  [25.033, 121.5654], // Taipei
  [47.3769, 8.5417], // Zurich
  [35.1796, 129.0756], // Busan
  [45.4642, 9.19], // Milan
];
const RAD = Math.PI / 180;
/** Angle between two places, in radians: the farther, the higher the arc. */
const apart = (lat: number, lng: number) =>
  2 * Math.asin(Math.sqrt(Math.sin(((lat - HOME.lat) * RAD) / 2) ** 2 + Math.cos(HOME.lat * RAD) * Math.cos(lat * RAD) * Math.sin(((lng - HOME.lng) * RAD) / 2) ** 2));
// Every route leaves Ulaanbaatar, a few at a time, each again every few seconds.
const routes = PLACES.map(([lat, lng], i) => ({
  order: 1 + i * 0.15,
  startLat: HOME.lat,
  startLng: HOME.lng,
  endLat: lat,
  endLng: lng,
  arcAlt: Math.min(0.6, 0.06 + 0.19 * apart(lat, lng)),
  color: colors[i % colors.length],
}));

/** No WebGL, or a file that did not arrive: the hero's words stand on their own. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function HeroGlobe({ view = "front" }: { view?: keyof typeof VIEWS }) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ moving: boolean; calm: boolean } | null>(null);
  useEffect(() => {
    if (!box.current || !document.createElement("canvas").getContext("webgl2")) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Not loaded before it is first seen: where its column is hidden, as on a phone, never.
    const watch = new IntersectionObserver(([e]) => setState((was) => (e.isIntersecting || was ? { moving: e.isIntersecting, calm } : was)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return (
    // The controls would take every touch; a swipe up or down must still scroll the page.
    <div ref={box} aria-hidden className="absolute inset-0 cursor-grab active:cursor-grabbing [&_*]:touch-pan-y!">
      {state && (
        <Quiet>
          <World data={routes} globeConfig={VIEWS[view][theme ?? "light"]} {...state} />
        </Quiet>
      )}
    </div>
  );
}
