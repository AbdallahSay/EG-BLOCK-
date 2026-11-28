/**
 * Pricing units. Quantities are stored in thousandths of the unit, prices per one unit.
 *
 * From the Excel file (purchases: value = quantity × price on every row):
 *  - سن / رمل: m³ (typical load 57 / 60, production rates sheet in m³).
 *  - اسمنت: ton (typical load ≈ 63 at 3,570–4,000).
 *  - بلوك / مصمت: thousand pieces. انترلوك: m². بالتات خشب: piece. نقل: trip.
 */
export const PRICE_UNITS = ['thousand_pieces', 'm2', 'm3', 'ton', 'piece', 'trip'] as const;
export type PriceUnit = (typeof PRICE_UNITS)[number];

export const UNIT_LABELS: Record<PriceUnit, string> = {
  thousand_pieces: 'ألف قطعة',
  m2: 'م²',
  m3: 'م³',
  ton: 'طن',
  piece: 'قطعة',
  trip: 'نقلة',
};

export function unitFromLabel(label: string): PriceUnit | null {
  const t = label.replace(/\s+/g, ' ').trim();
  const hit = (Object.entries(UNIT_LABELS) as [PriceUnit, string][]).find(([, l]) => l === t);
  if (hit) return hit[0];
  const aliases: Record<string, PriceUnit> = { 'م2': 'm2', 'م3': 'm3', 'متر مربع': 'm2', 'متر مكعب': 'm3', 'الف قطعة': 'thousand_pieces', 'ألف': 'thousand_pieces', 'الف': 'thousand_pieces' };
  return aliases[t] ?? null;
}
