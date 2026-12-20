// Reads a PDF or a picture of an invoice into plain text, entirely in the browser.
// Text PDFs are read with pdf.js; scanned pages and images go through Tesseract OCR.
// The file itself never leaves the user's computer.

import { CORRUPT, FileError } from "./file-check";

/** A page with fewer characters than this is treated as a scan and sent to OCR. */
const MIN_TEXT_CHARS = 30;
/** Render scale for OCR: 2 = about 150-200 dpi, enough for invoice print. */
const OCR_SCALE = 2;
const MAX_PAGES = 20;

export type DocumentText = { text: string; /** [read, total] when the PDF has more pages than are read. */ pages: [number, number] | null };
export type ReadProgress = (message: string) => void;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}

type TextBit = { str: string; x: number; y: number };

/** pdf.js returns loose text pieces; put pieces on the same height back into one line, left to right. */
function piecesToLines(bits: TextBit[]): string {
  const lines = new Map<number, TextBit[]>();
  for (const b of bits) {
    if (!b.str.trim()) continue;
    const key = Math.round(b.y / 3);
    const line = lines.get(key) ?? lines.get(key - 1) ?? lines.get(key + 1);
    if (line) line.push(b);
    else lines.set(key, [b]);
  }
  return [...lines.entries()]
    .sort((a, b) => b[0] - a[0]) // PDF y grows upwards: top of page first
    .map(([, line]) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((b) => b.str.trim())
        .join("  "),
    )
    .join("\n");
}

let ocrWorker: Promise<import("tesseract.js").Worker> | null = null;

async function ocr(image: HTMLCanvasElement | File): Promise<string> {
  if (!ocrWorker) {
    // Downloads the Mongolian + English language models once (a few MB); the invoice is not uploaded.
    ocrWorker = import("tesseract.js").then((t) => t.createWorker(["mon", "eng"]));
    ocrWorker.catch(() => (ocrWorker = null)); // download again next time
  }
  const worker = await ocrWorker;
  const { data } = await worker.recognize(image);
  return data.text;
}

async function readPdf(file: File, onProgress?: ReadProgress): Promise<DocumentText> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  const count = Math.min(doc.numPages, MAX_PAGES);
  for (let n = 1; n <= count; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const bits: TextBit[] = content.items.flatMap((it) =>
      "str" in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5] }] : [],
    );
    let text = piecesToLines(bits);
    if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
      onProgress?.(`Хуудас ${n}/${count}: зураг дээрх бичвэрийг уншиж байна…`);
      const viewport = page.getViewport({ scale: OCR_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      text = await ocr(canvas);
    } else {
      onProgress?.(`Хуудас ${n}/${count} уншлаа`);
    }
    pages.push(text);
  }
  const total = doc.numPages;
  await task.destroy();
  return { text: pages.join("\n\n"), pages: total > count ? [count, total] : null };
}

async function readImage(file: File, onProgress?: ReadProgress): Promise<DocumentText> {
  // A picture the browser cannot open would only fail later, inside the OCR library.
  await createImageBitmap(file).then(
    (b) => b.close(),
    () => {
      throw new FileError(CORRUPT);
    },
  );
  onProgress?.("Зураг дээрх бичвэрийг уншиж байна…");
  return { text: await ocr(file), pages: null };
}

/** Plain text of a PDF or an image; throws a Mongolian message when nothing readable is found. */
export async function readDocumentText(file: File, onProgress?: ReadProgress): Promise<DocumentText> {
  const doc = await (/\.pdf$/i.test(file.name) ? readPdf : readImage)(file, onProgress);
  if (doc.text.replace(/\s/g, "").length < MIN_TEXT_CHARS) {
    throw new FileError("Файлаас текст уншиж чадсангүй. Илүү тод скан эсвэл Excel файл оруулна уу.");
  }
  return doc;
}
