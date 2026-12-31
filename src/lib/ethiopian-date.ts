/**
 * Ethiopian (Ge'ez) calendar: 12 months of 30 days plus Pagume (5 or 6 days).
 * Converted through the Julian Day Number, so it's exact for any date.
 */
export type EthiopianDate = { year: number; month: number; day: number };

export const ETHIOPIAN_MONTHS = [
  "መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት",
  "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜ",
];
export const ETHIOPIAN_MONTHS_LATIN = [
  "Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit",
  "Megabit", "Miazia", "Genbot", "Sene", "Hamle", "Nehase", "Pagume",
];

const EPOCH = 1723856; // Julian Day Number offset of the Ethiopian era (Amete Mihret)

function toJdn(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

/** The Ethiopian date of a (local) Gregorian date. */
export function toEthiopian(date: Date): EthiopianDate {
  const jdn = toJdn(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const r = (((jdn - EPOCH) % 1461) + 1461) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  return { year, month: Math.floor(n / 30) + 1, day: (n % 30) + 1 };
}

/** e.g. "ታኅሣሥ 22, 2019" */
export function formatEthiopian(e: EthiopianDate): string {
  return `${ETHIOPIAN_MONTHS[e.month - 1]} ${e.day}, ${e.year}`;
}
