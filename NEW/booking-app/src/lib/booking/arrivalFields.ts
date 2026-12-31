/** Mirror the existing guest selector's constraints for direct mobile entry. */
export function validArrivalGuests(adults: number, children: number, infants: number): boolean {
  return (
    Number.isInteger(adults) &&
    adults >= 1 &&
    Number.isInteger(children) &&
    children >= 0 &&
    Number.isInteger(infants) &&
    infants >= 0 &&
    infants <= 10
  );
}

/** Changing arrival cannot leave a departure on or before the new arrival. */
export function arrivalRange(start: string, end: string): [string | null, string | null] {
  return [start || null, start && end > start ? end : null];
}
