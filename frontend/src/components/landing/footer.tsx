import { Globe } from "lucide-react";
import Link from "next/link";
import type { Copy } from "@/lib/landing-copy";

export function Footer({ t }: { t: Copy }) {
  const f = t.footer;
  // Only what exists. «Бидний тухай» goes under company and «Үйлчилгээний нөхцөл» under help once those pages are written.
  const groups = [
    { id: "product", title: f.product, links: [["#features", t.nav.features], ["#how", t.nav.how], ["/login", t.nav.login]] },
    { id: "company", title: f.company, links: [["#research", t.nav.research]] },
    { id: "help", title: f.help, links: [["#privacy", f.faq], ["/contact", f.contact], ["#privacy", f.privacy]] },
  ];
  const link = "inline-block rounded-md py-1.5 text-muted outline-offset-2 transition-colors hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:py-2.5";
  return (
    <footer className="w-full border-t border-line bg-ground text-[15px]">
      <div className="mx-auto w-full max-w-[1240px] px-5 pt-14 pb-8 sm:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.7fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <p className="text-[20px] font-bold tracking-[-0.025em]">Жинчин AI</p>
            <p className="mt-2.5 max-w-[260px] leading-relaxed text-muted">{f.about}</p>
          </div>
          {groups.map((g) => (
            <nav key={g.id} aria-labelledby={`foot-${g.id}`}>
              <p id={`foot-${g.id}`} className="font-semibold">
                {g.title}
              </p>
              <ul className="mt-2.5">
                {g.links.map(([href, name]) => (
                  <li key={name}>
                    {href.startsWith("#") ? (
                      <a href={href} className={link}>
                        {name}
                      </a>
                    ) : (
                      <Link href={href} className={link}>
                        {name}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line pt-6 text-[14px] text-muted">
          <p>
            © 2026 Жинчин AI. {f.rights}
          </p>
          <p className="flex items-center gap-2">
            <Globe className="size-4" aria-hidden />
            {f.language}
          </p>
        </div>
        <p className="mt-4 text-[13px] leading-relaxed text-muted">{f.advice}</p>
      </div>
    </footer>
  );
}
