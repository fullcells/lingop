export type Spell = (n: number) => string;

export const join = (...items: (string | number | false)[]) => items.filter(Boolean).join(" ");

// Keep field names when spoken order differs from Intl order (e.g. Tamil).
// Like clock(), the fields are supplied in the order they are spoken.
export type DateWords = { year: string | 0; month: string; day: string };

export function dateWords(dateUnits: DateWords, separator = " ", beforeYear = separator) {
  let date = "";
  for (const [field, value] of Object.entries(dateUnits)) {
    if (!value) continue;
    if (date) date += field === "year" ? beforeYear : separator;
    date += value;
  }
  return { date, dateUnits };
}

// Preserve the spoken units for annotating a digital clock. Property order
// follows speech, which can differ from the order on the display.
export type ClockWords = { hour: string; minute?: string | 0; dayPeriod?: string | false };

export function clockParts(units: ClockWords) {
  return Object.values(units).filter((unit): unit is string => Boolean(unit));
}

export function clock(units: ClockWords, separator = " ") {
  return { time: clockParts(units).join(separator), units };
}

// Small numbers cover clock values, month days and the last two digits of years.
export function decimal(
  small: string,
  tens: string,
  combine = (ten: string, unit: string) => ten + " " + unit,
): Spell {
  const units = small.split(" ");
  const multiples = tens.split(" ");
  return (n) => {
    const smallNumber = units[n];
    if (smallNumber !== undefined) return smallNumber;
    const ten = multiples[Math.floor(n / 10) - 1];
    const unit = units[n % 10];
    if (!ten || !unit) throw new RangeError("Number outside calendar vocabulary");
    return n % 10 ? combine(ten, unit) : ten;
  };
}

export function yearNumber(n: number, spell: Spell, thousand: string, hundred: string, separator = " ") {
  const scale = (count: number, unit: string) => (count ? spell(count) + separator + unit : "");
  return [
    scale(Math.floor(n / 1000), thousand),
    scale(Math.floor(n / 100) % 10, hundred),
    n % 100 ? spell(n % 100) : "",
  ]
    .filter(Boolean)
    .join(separator);
}
