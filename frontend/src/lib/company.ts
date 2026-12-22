// What a company says about itself, and its defaults. The first part is printed on its quotes.
export type Seller = { name: string; regNo: string | null; phone: string | null; email: string | null; address: string | null; /** Under the figures of a quote: how to pay, what is not included. */ terms: string | null };
export type Company = Seller & { /** Days a new quote stands, unless another number is chosen. */ quoteDays: number };

export const QUOTE_DAYS = [3, 7, 14, 30] as const;

/** What a quote needs and is not filled in yet. */
export const profileGaps = (c: Company): string[] => [!c.regNo && "регистр", !c.phone && "утас", !c.address && "хаяг"].filter((x): x is string => !!x);
