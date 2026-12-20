// Checks on an uploaded file before and while it is read. Every failure is a FileError with a message for the clerk.

/** A problem with the file itself; `message` is shown as it is. */
export class FileError extends Error {}

export const MAX_FILE_MB = 20;
/** backend/app.py reads only this many characters of a description. */
export const MAX_DESCRIPTION = 1000;

const SUPPORTED = "Excel (.xlsx), CSV (.csv, .tsv, .txt), PDF, зураг (.png, .jpg, .webp)";
export const CORRUPT = "Файл гэмтсэн эсвэл дутуу хуулагдсан тул уншиж чадсангүй. Эх файлыг нээж, дахин хадгалаад оруулна уу.";

/** For a PDF or picture: the reader itself is downloaded first, so the internet can also be the cause. */
export const UNREADABLE = "Файлыг уншиж чадсангүй. Файл гэмтсэн эсвэл интернэт тасарсан байж магадгүй. Дахин оролдоно уу.";

type Kind = "excel" | "text" | "pdf" | "image";

const KIND_BY_EXT: Record<string, Kind> = {
  xlsx: "excel", csv: "text", tsv: "text", txt: "text", pdf: "pdf", png: "image", jpg: "image", jpeg: "image", webp: "image",
};

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

/** What the first bytes say the file is, whatever its name says. */
function realKind(head: Uint8Array): Kind | "old-office" | "zip" | null {
  if (startsWith(head, [0x50, 0x4b])) return "zip"; // .xlsx is a zip
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0])) return "old-office"; // .xls, or .xlsx with a password
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47]) || startsWith(head, [0xff, 0xd8, 0xff])) return "image";
  if (ascii(head.slice(0, 4)) === "RIFF" && ascii(head.slice(8, 12)) === "WEBP") return "image";
  if (ascii(head).includes("%PDF-")) return "pdf"; // may follow a few other bytes
  return null;
}

/** The file's kind, or a FileError: wrong format, empty, too large, or contents that do not match the name. */
export async function checkFile(file: File): Promise<Kind> {
  const ext = file.name.toLowerCase().match(/\.([^.]+)$/)?.[1] ?? "";
  if (ext === "xls") throw new FileError("Хуучин .xls файлыг унших боломжгүй. Excel дээр нээгээд «Save As» → .xlsx болгож хадгалаад оруулна уу.");
  const kind = KIND_BY_EXT[ext];
  if (!kind) throw new FileError(`Энэ төрлийн файлыг унших боломжгүй. Оруулж болох файл: ${SUPPORTED}.`);
  if (file.size === 0) throw new FileError("Файл хоосон байна.");
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new FileError(`Файл хэт том байна. ${MAX_FILE_MB} MB хүртэл файл оруулна уу.`);

  const real = realKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
  if (kind === "excel" && real === "old-office")
    throw new FileError("Файл нууц үгтэй эсвэл хуучин .xls форматтай байна. Нууц үгийг нь арилгаад .xlsx болгож хадгалаад оруулна уу.");
  const matches = kind === "excel" ? real === "zip" : kind === "text" ? real === null : real === kind;
  if (!matches) {
    if (real === null) throw new FileError(CORRUPT);
    throw new FileError(`Файлын агуулга .${ext} өргөтгөлтэйгээ таарахгүй байна. Анх үүсгэсэн программаар нь нээж, зөв төрлөөр хадгалаад оруулна уу.`);
  }
  return kind;
}

/** Run a file reader; its own English errors become one clear message, ours pass through. */
export async function orCorrupt<T>(read: () => Promise<T>, message = CORRUPT): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof FileError) throw e;
    if (e instanceof Error && e.name === "PasswordException") throw new FileError("Файл нууц үгтэй байна. Нууц үгийг нь арилгаад дахин оруулна уу.");
    throw new FileError(e instanceof Error && e.name === "InvalidPDFException" ? CORRUPT : message);
  }
}

// Old Mongolian fonts kept Ө and Ү at the places of these Ukrainian letters in Windows-1251.
const OLD_MONGOLIAN: Record<string, string> = { Є: "Ө", є: "ө", Ї: "Ү", ї: "ү" };

/** Text of a CSV: UTF-8, UTF-16 (Excel "Unicode Text"), or Windows-1251 (Excel "CSV" on a Cyrillic computer). */
export function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes);
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.includes(0)) throw new FileError("Энэ нь текст файл биш байна. Excel дээр нээгээд .xlsx болгож хадгалаад оруулна уу.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const high = bytes.filter((b) => b >= 0x80);
    // Cyrillic letters, Ё/Ө/Ү, and the usual signs (quotes, dashes, №, °, ±, ·, non-breaking space).
    const expected = high.filter((b) => b >= 0xc0 || [0xa8, 0xb8, 0xaa, 0xba, 0xaf, 0xbf, 0xa0, 0xab, 0xbb, 0xb9, 0xb0, 0xb1, 0xb7].includes(b) || (b >= 0x91 && b <= 0x97));
    if (expected.length / high.length < 0.95)
      throw new FileError("Файлын үсгийн кодчилол танигдсангүй. Excel дээр «Save As» → «CSV UTF-8» эсвэл .xlsx болгож хадгалаад оруулна уу.");
    return new TextDecoder("windows-1251").decode(bytes).replace(/[ЄєЇї]/g, (c) => OLD_MONGOLIAN[c]);
  }
}

/** Letters already lost before the upload: "б?тээгдэх??н", "�", or UTF-8 read as Latin ("Ð‘Ð°"). */
export function hasBrokenLetters(text: string): boolean {
  return /\uFFFD|[а-яё]\?+[а-яё]|(^|\s)\?[а-яё]{2}|([ÐÑ].){3}/i.test(text);
}

/** A description no longer than the server reads. */
export function clip(text: string): string {
  return text.length <= MAX_DESCRIPTION ? text : text.slice(0, MAX_DESCRIPTION).replace(/[\uD800-\uDBFF]$/, "");
}

/** "3, 7, 9" or "3, 7, 9, 12, 15 ба өөр 4". */
export function numberList(nums: number[]): string {
  return nums.slice(0, 5).join(", ") + (nums.length > 5 ? ` ба өөр ${nums.length - 5}` : "");
}
