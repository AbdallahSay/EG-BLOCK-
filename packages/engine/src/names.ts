/**
 * Name unification for the codes sheet.
 *
 * The current Excel file has the same account written in several ways
 * ("بنك اهلى" and "بنك اهلى ", "6مليون" and "6 مليون", "مدينة النور" and "مدينه النور"),
 * which splits balances between two names. Every code therefore gets a key:
 *  - nameKey: two names with the same key are the same code (saving the second is refused).
 *  - looseKey: the key without any spaces; equal loose keys are shown as "similar" for a person
 *    to decide ("عبد الحميد" / "عبدالحميد"), never merged automatically.
 */

const DIACRITICS = /[ً-ْٰـ]/g; // harakat, superscript alef, tatweel
const ARABIC_DIGITS = /[٠-٩]/g;

/** Display form: trims and collapses repeated spaces, keeps the spelling as typed. */
export function cleanName(input: string): string {
  return input.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

export function nameKey(input: string): string {
  return cleanName(input)
    .replace(DIACRITICS, '')
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[×xX]/g, (c, i, s) => (/\d/.test(s[i - 1] ?? '') || /\d/.test(s[i + 1] ?? '') ? '*' : c))
    .replace(/\s*([./\-*_,()])\s*/g, '$1')
    .replace(/(\d)\s+(?=[^\d\s])/g, '$1')
    .replace(/([^\d\s])\s+(?=\d)/g, '$1')
    .toLowerCase();
}

export function looseKey(input: string): string {
  return nameKey(input).replace(/[\s.\-_/]/g, '');
}

export interface NamedCode { id: string; name: string }

export interface DuplicateGroup<T extends NamedCode = NamedCode> {
  /** same: identical after unification (must be merged). similar: differ only in spacing — a person decides. */
  kind: 'same' | 'similar';
  key: string;
  codes: T[];
}

/** Groups codes that are written differently but mean (or may mean) the same thing. */
export function findDuplicateGroups<T extends NamedCode>(codes: readonly T[]): DuplicateGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const c of codes) {
    const k = nameKey(c.name);
    if (!k) continue;
    byKey.set(k, [...(byKey.get(k) ?? []), c]);
  }
  const groups: DuplicateGroup<T>[] = [];
  for (const [key, list] of byKey) if (list.length > 1) groups.push({ kind: 'same', key, codes: list });

  const byLoose = new Map<string, string[]>();
  for (const k of byKey.keys()) {
    const l = k.replace(/[\s.\-_/]/g, '');
    byLoose.set(l, [...(byLoose.get(l) ?? []), k]);
  }
  for (const [key, keys] of byLoose) {
    if (keys.length < 2) continue;
    groups.push({ kind: 'similar', key, codes: keys.flatMap((k) => byKey.get(k)!) });
  }
  return groups;
}

/**
 * Egyptian mobile numbers. Excel stored them as numbers, so the leading zero is lost
 * (1119992499 → 01119992499). "بدون" or empty means no number.
 */
export function normalizePhone(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660)).trim();
  if (raw === '' || raw === 'بدون' || raw === '0') return null;
  let d = raw.replace(/[\s\-()+]/g, '');
  if (d.startsWith('0020')) d = d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = d.slice(2);
  if (/^1[0125]\d{8}$/.test(d)) d = '0' + d;
  return d;
}

export function isValidMobile(phone: string): boolean {
  return /^01[0125]\d{8}$/.test(phone);
}
