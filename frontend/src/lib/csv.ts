// CSV files that open well in Excel.

/** Quoted text; a leading = + - @ is kept from running as a formula. */
export const csvText = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;

/** Written as ="090121" so Excel keeps a code as text and does not drop the leading zero. */
export const csvCode = (v: string) => (/^\d+$/.test(v) ? `"=""${v}"""` : csvText(v));

export function saveCsv(fileName: string, csv: string): void {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: fileName }).click();
  URL.revokeObjectURL(url);
}
