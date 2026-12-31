/** A wheel month/year change clamps the day rather than rolling into another month. */
export function wheelDate(
  year: number,
  month: number,
  day: number,
  minDate: string,
  maxDate?: string,
): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const date = `${year}-${String(month).padStart(2, "0")}-${String(Math.min(lastDay, Math.max(1, day))).padStart(2, "0")}`;
  const bounded = date < minDate ? minDate : date;
  return maxDate && bounded > maxDate ? maxDate : bounded;
}

export function dateParts(value: string): { year: number; month: number; day: number } {
  const date = new Date(`${value}T12:00:00Z`);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** Three calendar years cover the ordinary horizon and the rare longer hotel window. */
export function pickerYears(firstYear: number): number[] {
  return [firstYear, firstYear + 1, firstYear + 2];
}

/** UTC date arithmetic avoids DST changing the requested number of nights. */
export function stayDeparture(arrival: string, nights: number): string {
  return new Date(Date.parse(`${arrival}T00:00:00Z`) + nights * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export function remainingNights(arrival: string, lastDate: string): number {
  return Math.max(0, Math.round((Date.parse(lastDate) - Date.parse(arrival)) / 86_400_000));
}

/** Current calendar date in the property's local time zone (YYYY-MM-DD). */
export function propertyToday(timeZone = "America/New_York", now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
