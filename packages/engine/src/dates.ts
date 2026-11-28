/**
 * Daybook date entry: the accountant types "24/11" (or "24/11/26", "24/11/2026")
 * and the system completes it to a full date shown as "الثلاثاء 24 نوفمبر 2026".
 *
 * Rule when the year is omitted: use the current year, unless that would put the
 * date in the future, in which case the previous year is used (entries are for
 * today, yesterday or older).
 */

const AR_WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export type IsoDate = string; // YYYY-MM-DD

function toArabicAsciiDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function isValid(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= days;
}

const iso = (y: number, m: number, d: number): IsoDate =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Parses short date input relative to `today` (ISO). Returns null when invalid.
 * Accepts separators / - . and the words "اليوم" / "امس" / "أمس".
 */
export function parseDateInput(input: string, today: IsoDate): IsoDate | null {
  const raw = toArabicAsciiDigits(input.trim());
  if (raw === '') return null;
  if (raw === 'اليوم') return today;
  if (raw === 'امس' || raw === 'أمس') return addDays(today, -1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    return isValid(y, m, d) ? raw : null;
  }
  const parts = raw.split(/[/\-.\s]+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const [ty, tm] = today.split('-').map(Number);
  const d = Number(parts[0]);
  const m = parts.length >= 2 ? Number(parts[1]) : tm;
  if (parts.length === 3) {
    let y = Number(parts[2]);
    if (parts[2].length <= 2) y += 2000;
    return isValid(y, m, d) ? iso(y, m, d) : null;
  }
  let y = ty;
  if (!isValid(y, m, d)) return isValid(y - 1, m, d) && iso(y - 1, m, d) <= today ? iso(y - 1, m, d) : null;
  if (iso(y, m, d) > today) y -= 1;
  return isValid(y, m, d) ? iso(y, m, d) : null;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** "2026-11-24" → "الثلاثاء 24 نوفمبر 2026" */
export function formatArabicDate(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${AR_WEEKDAYS[weekday]} ${d} ${AR_MONTHS[m - 1]} ${y}`;
}
