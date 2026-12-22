"use client";

import { useEffect, useState } from "react";
import results from "@/lib/eval-results.json";
import { firstHealth } from "@/lib/health";

const share = (a: number, b: number) => `${Math.round((100 * a) / b)}%`;

/**
 * Accuracy measured with scripts/eval.mjs. Shown only while the backend runs the same agent prompt that was
 * measured, so the numbers never describe another version.
 */
export function Accuracy() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    firstHealth().then((h) => {
      if (alive) setVersion(h?.prompt_version ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);

  const sets = results.filter((r) => r.prompt === version);
  const main = sets.find((r) => r.n8 > 0);
  if (!main) return null;
  return (
    <section aria-label="Хэмжсэн нарийвчлал" className="anim-rise flex flex-col gap-5 pt-8">
      <div className="grid gap-y-7 sm:grid-cols-3">
        <Figure value={share(main.right8, main.n8)} text="8 оронтой кодыг яг зөв олсон" />
        <Figure value={share(main.readyRight8, main.readyN8)} text="«Бэлэн» кодын нарийвчлал" divided />
        <Figure value={String(main.n)} text="сургалтад ороогүй бараагаар туршсан" divided />
      </div>
      <p className="text-center text-[13px] text-ink/60">
        Эх сурвалж: gaali.mn · {main.date} · {main.model}
      </p>
      <details className="mx-auto w-full max-w-[720px] text-[13px]">
        <summary className="cursor-pointer py-1 text-center font-medium text-ink/70 hover:text-ink">Дэлгэрэнгүй</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left">
            <thead className="text-xs text-ink/60">
              <tr>
                {["Жишиг бараа", "Тоо", "6 орон зөв", "8 орон зөв", "Шууд бэлэн", "«Бэлэн» нь зөв"].map((h) => (
                  <th key={h} scope="col" className="py-2 pr-4 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular">
              {sets.map((r) => (
                <tr key={r.name} className="border-t border-ink/10">
                  <td className="py-2 pr-4">{r.name}</td>
                  <td className="py-2 pr-4">{r.n}</td>
                  <td className="py-2 pr-4">{share(r.right6, r.n)}</td>
                  <td className="py-2 pr-4">{r.n8 ? share(r.right8, r.n8) : "–"}</td>
                  <td className="py-2 pr-4">{share(r.ready, r.n)}</td>
                  <td className="py-2 pr-4">{r.readyN8 ? share(r.readyRight8, r.readyN8) : share(r.readyRight6, r.ready)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-[720px] text-ink/65">
          Эдгээр жишиг бараа голчлон хүнсний ногоо, жимс, мах тул бусад төрлийн бараанд үр дүн өөр гарч болно. АНУ-ын шийдвэрт орсон нь ангилахад
          маргаантай байсан бараа бөгөөд кодын зөвхөн эхний 6 орныг харьцуулсан. AI загвар: {main.model}.
        </p>
      </details>
    </section>
  );
}

function Figure({ value, text, divided }: { value: string; text: string; divided?: boolean }) {
  return (
    <p className={`flex flex-col items-center gap-1.5 px-5 text-center ${divided ? "sm:border-l sm:border-line" : ""}`}>
      <span className="tabular text-[48px] leading-none font-bold tracking-[-0.04em]">{value}</span>
      <span className="text-[15px] text-ink/65">{text}</span>
    </p>
  );
}
