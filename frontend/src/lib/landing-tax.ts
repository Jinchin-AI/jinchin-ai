// The tax calculator of the start page: its goods, and the same sum as the app's own (cost.ts) for goods with duty and
// VAT only. tests/landing-demo.test.mjs holds the two together.
export const TAX_GOODS = [
  { id: "bag", code: "42022100" },
  { id: "earphones", code: "85183000" },
  { id: "kettle", code: "85167900" },
  { id: "laptop", code: "84713000" },
] as const;

/** `dutyRate` and `vatRate` in percent. VAT is taken on the value with the duty in it. */
export function importTax(value: number, dutyRate: number, vatRate: number) {
  const duty = (value * dutyRate) / 100;
  const vat = ((value + duty) * vatRate) / 100;
  return { duty, vat, total: duty + vat, landed: value + duty + vat };
}
