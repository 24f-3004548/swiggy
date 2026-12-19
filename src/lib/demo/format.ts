const wholeRupees = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const fractionalRupees = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats integer paise for display, e.g. 12900 → "₹129", 1050 → "₹10.50". */
export function formatRupees(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError("Amount must be a safe integer number of paise");
  }
  const sign = paise < 0 ? "−" : "";
  const abs = Math.abs(paise);
  const formatter = abs % 100 === 0 ? wholeRupees : fractionalRupees;
  return `${sign}₹${formatter.format(abs / 100)}`;
}

const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** "fourth" for 4; numeric fallback above ten. */
export function ordinalWord(n: number): string {
  if (ORDINALS[n]) return ORDINALS[n];
  const lastTwo = n % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}
