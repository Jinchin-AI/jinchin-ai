"use client";
// Panels made from the invoices kept in this browser: prices and supplier letters never reach the server.

import Link from "next/link";
import { useEffect, useState } from "react";
import { rowCosts, sumCosts } from "@/lib/cost";
import { listShipments, loadShipment, type Draft } from "@/lib/draft";
import { mnt } from "@/lib/money";
import { openQuestions } from "@/lib/supplier-letter";
import { when } from "@/lib/when";
import { useFx } from "../cost-fields";
import { fetchMe } from "../use-me";
import { Card, Empty, Item, List, quiet } from "./parts";

type Local = Draft & { id: string; name: string };

/** Null while they load. */
function useLocal(): Local[] | null {
  const [list, setList] = useState<Local[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const me = await fetchMe();
      const found = await Promise.all((await listShipments(me)).map(async (s) => ({ s, d: await loadShipment(s.id, me) })));
      if (alive) setList(found.flatMap(({ s, d }) => (d ? [{ ...d, id: s.id, name: s.name }] : [])));
    })();
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

const Wait = () => <div role="status" aria-label="Ачаалж байна" className="h-16 animate-pulse rounded-2xl bg-ink/[0.03]" />;

export function LocalCosts() {
  const list = useLocal();
  const fx = useFx();
  return (
    <Card title="Тооцоолсон өртөг, үр дүн" note="Үнэ зөвхөн энэ хөтөчид хадгалагдана. Нээгээд Excel-ээр татна.">
      {!list ? (
        <Wait />
      ) : list.length === 0 ? (
        <Empty>Энэ төхөөрөмж дээр нэхэмжлэх алга.</Empty>
      ) : (
        <List>
          {list.slice(0, 5).map((d) => {
            const sum = sumCosts(rowCosts(d.rows, d.settings, fx.rates));
            return (
              <Item
                key={d.id}
                href={`/invoice?open=${d.id}`}
                title={d.name}
                detail={sum.counted === 0 ? "Үнэ, валютыг нь оруулбал тооцно" : `Үүнээс татвар ${mnt(sum.total)}${sum.missing ? ` · ${sum.missing} бараа ороогүй` : ""}`}
                end={sum.counted > 0 && <span className="tabular font-semibold">{mnt(sum.landed)}</span>}
              />
            );
          })}
        </List>
      )}
    </Card>
  );
}

export function SupplierReplies() {
  const list = useLocal();
  const waiting = (list ?? []).flatMap((d) => {
    const open = openQuestions(d.rows);
    const left = d.sent?.list.filter((s) => open.some((q) => q.line === s.line && q.question === s.question)).length ?? 0;
    return left > 0 ? [{ d, left }] : [];
  });
  return (
    <Card title="Нийлүүлэгчийн хариу" note="Энэ хөтчөөс илгээсэн асуултууд.">
      {!list ? (
        <Wait />
      ) : waiting.length === 0 ? (
        <Empty>Хүлээж буй хариу алга.</Empty>
      ) : (
        <List>
          {waiting.map(({ d, left }) => (
            <Item key={d.id} href={`/invoice?open=${d.id}`} title={d.name} detail={`${left} асуултын хариу хүлээж байна`} />
          ))}
        </List>
      )}
    </Card>
  );
}

/** Invoices the AI has read but the client has not sent: nobody at the company knows of them yet. */
export function Drafts() {
  const list = (useLocal() ?? []).filter((d) => !d.shipped?.sent);
  if (list.length === 0) return null;
  return (
    <Card title="Илгээгээгүй нэхэмжлэх" note="Зөвхөн энэ хөтөчид байгаа. Мэдүүлэгч харахын тулд илгээнэ үү." wide>
      <List>
        {list.slice(0, 5).map((d) => {
          const open = d.rows.filter((r) => r.state === "check").length + d.total - d.rows.length;
          return (
            <Item
              key={d.id}
              title={d.name}
              detail={`${d.total} бараа${open > 0 ? ` · ${open} асуулттай` : " · илгээхэд бэлэн"} · ${when(d.at)}`}
              end={
                <Link href={`/invoice?open=${d.id}`} aria-label={`${d.name}: үргэлжлүүлэх`} className={`${quiet} inline-block`}>
                  Үргэлжлүүлэх
                </Link>
              }
            />
          );
        })}
      </List>
    </Card>
  );
}
