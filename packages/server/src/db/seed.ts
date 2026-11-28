/**
 * Base data taken from the factory's current Excel file: products and pieces per pallet.
 * Run once on an empty database.
 */
import { createDb } from './client';
import { items, settings } from './schema';

export const BASE_ITEMS = [
  { code: 'S-6-12-25', name: 'مصمت 6×12×25', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 640 },
  { code: 'S-6-10-20', name: 'مصمت 6×10×20', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 1040 },
  { code: 'B-20-20-40', name: 'بلوك 20×20×40', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 105 },
  { code: 'B-25-20-40', name: 'بلوك 25×20×40', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 84 },
  { code: 'B-12-20-40', name: 'بلوك 12×20×40', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 186 },
  { code: 'B-10-20-40', name: 'بلوك 10×20×40', priceUnit: 'thousand_pieces' as const, piecesPerPallet: 210 },
];

export async function seedBase(url?: string) {
  const { db, sql } = createDb(url);
  await db.insert(items).values(BASE_ITEMS).onConflictDoNothing();
  await db.insert(settings).values({ key: 'unbilled_alert_bp', value: '3000' }).onConflictDoNothing();
  // General Egyptian VAT rate; the rate per product is to be confirmed with the accountant.
  await db.insert(settings).values({ key: 'default_vat_bp', value: '1400' }).onConflictDoNothing();
  await sql.end();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await seedBase();
  console.log('base data seeded');
}
