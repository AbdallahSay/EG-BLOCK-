/** Normalizes Arabic text so typing the first letters matches regardless of hamza/ta-marbuta forms. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matches(text: string, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  return norm(text).split(' ').some((w) => w.startsWith(q)) || norm(text).includes(q);
}
