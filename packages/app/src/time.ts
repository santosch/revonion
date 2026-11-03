const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["minute", 60],
  ["hour", 60],
  ["day", 24],
  ["week", 7],
  ["month", 4.35],
  ["year", 12],
];

/** "3 hr. ago", "yesterday": how long ago `iso` was, roughly. */
export function ago(iso: string, now = Date.now()): string {
  let value = (Date.parse(iso) - now) / 60_000;
  let unit: Intl.RelativeTimeFormatUnit = "minute";
  for (const [step, size] of STEPS.slice(1)) {
    if (Math.abs(value) < size) break;
    value /= size;
    unit = step;
  }
  return Math.abs(value) < 1 && unit === "minute" ? "just now" : RELATIVE.format(Math.round(value), unit);
}

/** A date and time as the reader's locale writes it, for tooltips. */
export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
