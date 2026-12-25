// Sample invoice for "Жишээ бараагаар туршиж үзэх": a different mix of goods on every click,
// with quantities, USD prices and weights, so the tax estimate and the border check work as on a real invoice.

/** Name, quantity, unit, unit price in USD, country of origin, net kg per unit. Made-up but plausible. */
type Sample = [name: string, qty: number, unit: string, price: number, origin: string, kg: number];

// Units the declaration reads as they are (pcs, kg, l, pairs, m); goods declared in kg take the net weight.
const CLEAR: Sample[] = [
  ["Men's cotton knit T-shirt, short sleeve", 500, "pcs", 4.5, "China", 0.18],
  ['Laptop computer 15.6", 1.8 kg', 20, "pcs", 520, "China", 1.8],
  ["Portland cement, grey, 50 kg bags", 1000, "bag", 4.2, "China", 50],
  ["LED light bulbs, E27, 9W", 2000, "pcs", 0.6, "China", 0.05],
  ["Stainless steel kitchen sink, single bowl", 120, "pcs", 38, "China", 6.5],
  ["Front ceramic brake pads for passenger cars", 300, "pcs", 14, "Korea", 1.2],
  ["Monocrystalline solar panel 550W", 60, "pcs", 95, "China", 27],
  ["Porcelain coffee mugs, glazed, 350 ml", 1200, "pcs", 1.3, "China", 0.35],
  ["New radial tires for passenger cars 205/55R16", 200, "pcs", 42, "China", 9],
  ["Canned lager beer, 500 ml cans, 4.8% alcohol", 2400, "l", 1.4, "Germany", 1.02],
  ["Cordless electric drill, 18V", 150, "pcs", 28, "China", 1.6],
  ["Ball bearings, radial, 30 mm bore", 1000, "pcs", 1.8, "China", 0.12],
  ["Smartphone, 5G, 256GB", 50, "pcs", 310, "China", 0.2],
  ["Women's leather handbag", 80, "pcs", 35, "China", 0.9],
  ["Frozen salmon fillets", 1500, "kg", 9.5, "Russia", 1],
  ["Plastic storage boxes with lids, polypropylene", 600, "pcs", 2.4, "China", 0.6],
  ["Wooden office desk", 40, "pcs", 85, "China", 28],
  ["Children's bicycle, 16 inch wheels", 100, "pcs", 32, "China", 8],
  ["Electric kettle, 1.7 L, stainless steel", 300, "pcs", 9, "China", 1.1],
  ["Instant noodles, chicken flavour", 1000, "kg", 1.9, "Korea", 1],
  ["Copper electrical wire, PVC insulated, 2.5 mm²", 5000, "m", 0.45, "China", 0.03],
  ["Split air conditioner, 12000 BTU", 30, "pcs", 260, "China", 38],
  ["Disposable nitrile gloves", 500, "kg", 6.5, "China", 1],
  ["Toothpaste, 100 g tubes", 1000, "pcs", 0.8, "Korea", 0.12],
  ["Printer toner cartridges", 200, "pcs", 18, "China", 0.9],
  ["Ухаалаг гар утас, 128GB", 50, "ш", 240, "China", 0.2],
  ["Хүүхдийн тоглоомын машин, хуванцар", 400, "ш", 3.5, "China", 0.4],
  ["Портланд цемент, 50 кг уут", 1000, "уут", 4.2, "China", 50],
  ["Ноолууран сүлжмэл цамц, эмэгтэй", 50, "ш", 60, "China", 0.3],
  ["Шар айраг, лаазтай, 500 мл", 2400, "л", 1.4, "Germany", 1.02],
  ["Нарны зайн хавтан", 60, "ш", 95, "China", 27],
  ["Зөөврийн компьютер", 20, "ш", 520, "China", 1.8],
  ["Шаазан аяга", 1200, "ш", 1.3, "China", 0.35],
  ["Автомашины дугуй", 200, "ш", 42, "China", 9],
  ["Бэлэн гоймон", 1000, "кг", 1.9, "Korea", 1],
  ["Эмэгтэй савхин цүнх", 80, "ш", 35, "China", 0.9],
  ["Цахилгаан данх", 300, "ш", 9, "China", 1.1],
  ["Хөлдөөсөн загас", 1500, "кг", 9.5, "Russia", 1],
  ["Тагтай хуванцар сав", 600, "ш", 2.4, "China", 0.6],
  ["Оффисын модон ширээ", 40, "ш", 85, "China", 28],
];

// Lines that usually make the agent ask for a missing detail (material, knit or woven, size).
const ASK: Sample[] = [
  ["Эрэгтэй хөвөн цамц", 300, "ш", 6, "China", 0.25],
  ["Тахианы хөлдөөсөн мах", 2000, "кг", 2.8, "Russia", 1],
  ["Men's black jacket", 100, "pcs", 22, "China", 0.9],
  ["Electric motor for industrial pump", 10, "pcs", 450, "China", 35],
  ["Women's dress", 200, "pcs", 12, "China", 0.35],
  ["Steel pipes", 3000, "kg", 1.1, "China", 1],
  ["Хүүхдийн гутал", 240, "хос", 8, "China", 0.5],
  ["Plastic film", 1000, "kg", 1.9, "China", 1],
  ["Цахилгаан кабель", 2000, "метр", 0.6, "China", 0.08],
  ["Цай", 500, "кг", 4, "China", 1],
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
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** The mix as a small CSV invoice, read like any uploaded file. */
export function sampleInvoice(): File {
  const head = ["No", "Description of goods", "Qty", "Unit", "Unit price (USD)", "Amount (USD)", "Net weight (kg)", "Gross weight (kg)", "Country of origin"];
  const body = pick().map(([name, qty, unit, price, origin, kg], i) => {
    const net = round(qty * kg, 1);
    return [i + 1, name, qty, unit, price, round(qty * price), net, round(net * 1.06 + 2, 1), origin];
  });
  const csv = [head, ...body].map((r) => r.map(cell).join(",")).join("\n");
  return new File([csv], "Жишээ нэхэмжлэх.csv", { type: "text/csv" });
}
