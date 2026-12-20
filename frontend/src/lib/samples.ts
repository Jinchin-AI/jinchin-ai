// Sample invoice lines for "Жишээгээр турших": a different mix of goods on every click.

const CLEAR = [
  "Men's cotton knit T-shirt, short sleeve",
  'Laptop computer 15.6", 1.8 kg',
  "Portland cement, grey, 50 kg bags",
  "LED light bulbs, E27, 9W",
  "Stainless steel kitchen sink, single bowl",
  "Front ceramic brake pads for passenger cars",
  "Monocrystalline solar panel 550W",
  "Porcelain coffee mugs, glazed, 350 ml",
  "New radial tires for passenger cars 205/55R16",
  "Canned lager beer, 500 ml, 4.8% alcohol",
  "Cordless electric drill, 18V",
  "Ball bearings, radial, 30 mm bore",
  "Smartphone, 5G, 256GB",
  "Women's leather handbag",
  "Frozen salmon fillets",
  "Plastic storage boxes with lids, polypropylene",
  "Wooden office desk",
  "Children's bicycle, 16 inch wheels",
  "Electric kettle, 1.7 L, stainless steel",
  "Instant noodles, chicken flavour",
  "Copper electrical wire, PVC insulated, 2.5 mm²",
  "Split air conditioner, 12000 BTU",
  "Disposable nitrile gloves",
  "Toothpaste, 100 g tubes",
  "Printer toner cartridges",
  "Ухаалаг гар утас, 128GB",
  "Хүүхдийн тоглоомын машин, хуванцар",
  "Портланд цемент, 50 кг уут",
  "Ноолууран сүлжмэл цамц, эмэгтэй",
  "Шар айраг, лаазтай",
  "Нарны зайн хавтан",
  "Зөөврийн компьютер",
  "Шаазан аяга",
  "Автомашины дугуй",
  "Бэлэн гоймон",
  "Эмэгтэй савхин цүнх",
  "Цахилгаан данх",
  "Хөлдөөсөн загас",
  "Тагтай хуванцар сав",
  "Оффисын модон ширээ",
];

// Lines that usually make the agent ask for a missing detail (material, knit or woven, size).
const ASK = [
  "Эрэгтэй хөвөн цамц",
  "Тахианы хөлдөөсөн мах",
  "Men's black jacket",
  "Electric motor for industrial pump",
  "Women's dress",
  "Steel pipes",
  "Хүүхдийн гутал",
  "Plastic film",
  "Цахилгаан кабель",
  "Цай",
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
export function sampleLines(): string {
  return shuffle([...shuffle(ASK).slice(0, 2), ...shuffle(CLEAR).slice(0, 4)]).join("\n");
}
