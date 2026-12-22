const STEPS = [
  { title: "Уншина", text: "Нэхэмжлэхийн бараа бүрийг уншаад, үнэ, нийлүүлэгчийг таны браузерт нууна." },
  { title: "Хайна", text: "Сургасан загвар 5,613 кодоос хамгийн ойрыг нь шүүнэ." },
  { title: "Шийднэ", text: "AI БТКУС-ийн дүрмээр кодыг сонгоод, яагаад гэдгийг тайлбарлана." },
  { title: "Бэлдэнэ", text: "Татвар, гаалийн шаардлагыг тооцоод, мэдүүлгийн Excel-ийг гаргана." },
];

/** What happens to an invoice, in four steps, under the start page. */
export function HowItWorks() {
  return (
    <section aria-labelledby="how" className="flex flex-col gap-6 pt-10">
      <h2 id="how" className="text-center text-[28px] leading-tight font-bold tracking-[-0.035em] sm:text-[36px]">
        Хэрхэн ажилладаг вэ
      </h2>
      <ol className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, k) => (
          <li key={s.title} className="flex flex-col gap-2.5 rounded-[22px] bg-paper p-5 shadow-[var(--shadow)]">
            <span className="tabular flex size-[30px] items-center justify-center rounded-full bg-brand/10 text-sm font-bold text-brand-strong">{k + 1}</span>
            <span className="text-lg font-bold tracking-[-0.02em]">{s.title}</span>
            <span className="text-[15px] leading-relaxed text-ink/65">{s.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
