// Sample invoice for "Жишээ бараагаар туршиж үзэх": a different mix of goods on every click,
// with quantities and USD prices so the tax estimate works as on a real invoice.

/** Name, quantity, unit, unit price in USD, country of origin. Made-up but plausible prices. */
type Sample = [name: string, qty: number, unit: string, price: number, origin: string];

const CLEAR: Sample[] = [
  ["Men's cotton knit T-shirt, short sleeve", 500, "pcs", 4.5, "China"],
  ['Laptop computer 15.6", 1.8 kg', 20, "pcs", 520, "China"],
  ["Portland cement, grey, 50 kg bags", 1000, "bag", 4.2, "China"],
  ["LED light bulbs, E27, 9W", 2000, "pcs", 0.6, "China"],
  ["Stainless steel kitchen sink, single bowl", 120, "pcs", 38, "China"],
  ["Front ceramic brake pads for passenger cars", 300, "set", 14, "Korea"],
  ["Monocrystalline solar panel 550W", 60, "pcs", 95, "China"],
  ["Porcelain coffee mugs, glazed, 350 ml", 1200, "pcs", 1.3, "China"],
  ["New radial tires for passenger cars 205/55R16", 200, "pcs", 42, "China"],
  ["Canned lager beer, 500 ml, 4.8% alcohol", 4800, "can", 0.7, "Germany"],
  ["Cordless electric drill, 18V", 150, "pcs", 28, "China"],
  ["Ball bearings, radial, 30 mm bore", 1000, "pcs", 1.8, "China"],
  ["Smartphone, 5G, 256GB", 50, "pcs", 310, "China"],
  ["Women's leather handbag", 80, "pcs", 35, "China"],
  ["Frozen salmon fillets", 1500, "kg", 9.5, "Russia"],
  ["Plastic storage boxes with lids, polypropylene", 600, "pcs", 2.4, "China"],
  ["Wooden office desk", 40, "pcs", 85, "China"],
  ["Children's bicycle, 16 inch wheels", 100, "pcs", 32, "China"],
  ["Electric kettle, 1.7 L, stainless steel", 300, "pcs", 9, "China"],
  ["Instant noodles, chicken flavour", 2400, "pack", 0.35, "Korea"],
  ["Copper electrical wire, PVC insulated, 2.5 mm²", 5000, "m", 0.45, "China"],
  ["Split air conditioner, 12000 BTU", 30, "pcs", 260, "China"],
  ["Disposable nitrile gloves", 500, "box", 3.2, "China"],
  ["Toothpaste, 100 g tubes", 1000, "pcs", 0.8, "Korea"],
  ["Printer toner cartridges", 200, "pcs", 18, "China"],
  ["Ухаалаг гар утас, 128GB", 50, "ш", 240, "China"],
  ["Хүүхдийн тоглоомын машин, хуванцар", 400, "ш", 3.5, "China"],
  ["Портланд цемент, 50 кг уут", 1000, "уут", 4.2, "China"],
  ["Ноолууран сүлжмэл цамц, эмэгтэй", 50, "ш", 60, "China"],
  ["Шар айраг, лаазтай", 4800, "лааз", 0.7, "Germany"],
  ["Нарны зайн хавтан", 60, "ш", 95, "China"],
  ["Зөөврийн компьютер", 20, "ш", 520, "China"],
  ["Шаазан аяга", 1200, "ш", 1.3, "China"],
  ["Автомашины дугуй", 200, "ш", 42, "China"],
  ["Бэлэн гоймон", 2400, "ш", 0.35, "Korea"],
  ["Эмэгтэй савхин цүнх", 80, "ш", 35, "China"],
  ["Цахилгаан данх", 300, "ш", 9, "China"],
  ["Хөлдөөсөн загас", 1500, "кг", 9.5, "Russia"],
  ["Тагтай хуванцар сав", 600, "ш", 2.4, "China"],
  ["Оффисын модон ширээ", 40, "ш", 85, "China"],
];

// Lines that usually make the agent ask for a missing detail (material, knit or woven, size).
const ASK: Sample[] = [
  ["Эрэгтэй хөвөн цамц", 300, "ш", 6, "China"],
  ["Тахианы хөлдөөсөн мах", 2000, "кг", 2.8, "Russia"],
  ["Men's black jacket", 100, "pcs", 22, "China"],
  ["Electric motor for industrial pump", 10, "pcs", 450, "China"],
  ["Women's dress", 200, "pcs", 12, "China"],
  ["Steel pipes", 3000, "kg", 1.1, "China"],
  ["Хүүхдийн гутал", 240, "хос", 8, "China"],
  ["Plastic film", 1000, "kg", 1.9, "China"],
  ["Цахилгаан кабель", 2000, "м", 0.6, "China"],
  ["Цай", 500, "кг", 4, "China"],
];

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Six random lines, two of them ambiguous so the agent's questions show up. */
const pick = () => shuffle([...shuffle(ASK).slice(0, 2), ...shuffle(CLEAR).slice(0, 4)]);

const cell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The mix as a small CSV invoice, read like any uploaded file. */
export function sampleInvoice(): File {
  const head = ["No", "Description of goods", "Qty", "Unit", "Unit price (USD)", "Amount (USD)", "Country of origin"];
  const body = pick().map(([name, qty, unit, price, origin], i) => [i + 1, name, qty, unit, price, Math.round(qty * price * 100) / 100, origin]);
  const csv = [head, ...body].map((r) => r.map(cell).join(",")).join("\n");
  return new File([csv], "Жишээ нэхэмжлэх.csv", { type: "text/csv" });
}
