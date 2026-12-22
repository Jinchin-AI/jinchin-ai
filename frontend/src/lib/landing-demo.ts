// Three answers of the live agent, recorded on DEMO_DATE and replayed on the public start page: the codes it
// shortlisted, the steps it took and one sentence of its reason, word for word. Only `name` and `path` are ours.
// To record again: classify the three `line`s on «Нэг бараа» and copy candidates, search_top, steps and reason.

export const DEMO_DATE = "2026-12-22";
export const DEMO_ALL = 5613;

/** `adds`: at this step the chosen code joins the shortlist; the search had not found it. */
export type DemoStep = { text: string; adds?: true };

export type DemoAnswer = {
  name: string;
  line: string;
  /** How many codes the search kept, and the closest of them. */
  kept: number;
  shortlist: string[];
  /** The search's own first pick, before the AI decided. */
  first: string;
  steps: DemoStep[];
  code: string;
  /** What the first 2, 4 and 6 digits mean. */
  path: [string, string, string];
  reason: string;
};

export const DEMO_ANSWERS: readonly DemoAnswer[] = [
  {
    name: "LED гэрэл",
    line: "LED ceiling lamp",
    kept: 19,
    shortlist: ["853929", "853941", "853922", "853910", "851310", "851390", "853949", "853939", "853661", "940529", "853931"],
    first: "853929",
    steps: [
      { text: "5,613 кодоос хамгийн ойр 19 кодыг ялгасан" },
      { text: "85-р бүлгийн тайлбарыг уншсан" },
      { text: "94.05 зүйлийн 15 дэд зүйлийг нэмж харсан", adds: true },
      { text: "Өөр түлхүүр үгээр хайсан" },
    ],
    code: "94051100",
    path: ["Тавилга, гэрэлтүүлэг", "Гэрэлтүүлгийн хэрэгсэл", "Таазны, ханын LED"],
    reason: "Зөвхөн LED гэрлийн үүсгүүр ашиглах зориулалттай таазны гэрэл тул 9405.11 дэд зүйлд ангилагдана.",
  },
  {
    name: "Футболк",
    line: "Men's cotton knit T-shirt, short sleeve",
    kept: 20,
    shortlist: ["610910", "610990", "610520", "610510", "610590", "611420", "620520", "620530", "620590", "611430", "611020", "611490"],
    first: "610910",
    steps: [{ text: "5,613 кодоос хамгийн ойр 20 кодыг ялгасан" }, { text: "61-р бүлгийн тайлбарыг уншсан" }],
    code: "61091000",
    path: ["Сүлжмэл хувцас", "Футболк, майк", "Хөвөн"],
    reason: "Хөвөн даавуун сүлжмэл богино ханцуйтай футболка тул 61.09 зүйлд шууд хамаарна.",
  },
  {
    name: "Нарны хавтан",
    line: "Monocrystalline solar panel 550W",
    kept: 17,
    shortlist: ["854143", "850172", "850171", "854142", "271600", "850180", "841912", "854149", "850434", "854159", "851390", "854190"],
    first: "850172",
    steps: [{ text: "5,613 кодоос хамгийн ойр 17 кодыг ялгасан" }, { text: "85, 27-р бүлгийн тайлбарыг уншсан" }],
    code: "85414300",
    path: ["Цахилгаан тоног төхөөрөмж", "Хагас дамжуулагч", "Панельд угсарсан нарны элемент"],
    reason: "Панельд угсарсан нарны фотогальваник элемент нь 85.41 зүйлийн тодорхойлолтод шууд заагдсан тул 8541.43 дэд зүйлд ангилагдана.",
  },
];
