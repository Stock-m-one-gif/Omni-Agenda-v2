// Local-date helpers. We intentionally avoid `toISOString()` because it converts
// to UTC and shifts the day for any non-UTC timezone (e.g. Africa/Casablanca, UTC+1).
// Event dates are stored as plain YYYY-MM-DD strings representing the user's local day.

/** Format a Date as YYYY-MM-DD using LOCAL calendar fields (no timezone shift). */
export const toLocalIsoDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/** Parse a YYYY-MM-DD string into a Date at local midnight (no timezone shift). */
export const parseLocalDate = (iso: string): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
};

export const todayLocalIso = (): string => toLocalIsoDate(new Date());
