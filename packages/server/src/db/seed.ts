/**
 * Base data taken from the factory's current Excel file ("COOD" sheet and the sales / purchases
 * sheets): items, their groups, pricing units and pieces per pallet; cash boxes and banks.
 * Run once on an empty database; running again adds only what is missing.
 *
 * Units marked "inferred" come from the numbers in the file (value = quantity × price), not from
 * a unit column — the file has none.
 */
import { nameKey, cleanName, type PriceUnit } from '@egblock/engine';
import { createDb } from './client';
import { items, settings, codes } from './schema';

interface BaseItem { code: string; name: string; groupName: string; priceUnit: PriceUnit; piecesPerPallet?: number; notes?: string }

const INFERRED = 'الوحدة مستنتجة من ملف Excel';
const CURB = 'الوحدة غير مذكورة في ملف Excel (الكميات أعداد صحيحة) — تحتاج تأكيد من فاتورة المورد. صنف مشترى ويعاد بيعه';

export const BASE_ITEMS: BaseItem[] = [
  // Products sold — price per thousand pieces.
  { code: 'S-6-12-25', name: 'مصمت 6×12×25', groupName: 'مصمت', priceUnit: 'thousand_pieces', piecesPerPallet: 640 },
  { code: 'S-6-10-20', name: 'مصمت 6×10×20', groupName: 'مصمت', priceUnit: 'thousand_pieces', piecesPerPallet: 1040 },
  { code: 'S-15-20-40', name: 'مصمت 15×20×40', groupName: 'مصمت', priceUnit: 'thousand_pieces' },
  { code: 'B-20-20-40', name: 'بلوك 20×20×40', groupName: 'بلوك', priceUnit: 'thousand_pieces', piecesPerPallet: 105 },
  { code: 'B-25-20-40', name: 'بلوك 25×20×40', groupName: 'بلوك', priceUnit: 'thousand_pieces', piecesPerPallet: 84 },
  { code: 'B-12-20-40', name: 'بلوك 12×20×40', groupName: 'بلوك', priceUnit: 'thousand_pieces', piecesPerPallet: 186 },
  { code: 'B-10-20-40', name: 'بلوك 10×20×40', groupName: 'بلوك', priceUnit: 'thousand_pieces', piecesPerPallet: 210 },
  { code: 'BN-20-20-40', name: 'بلوك ناعم 20×20×40', groupName: 'بلوك', priceUnit: 'thousand_pieces' },
  { code: 'BS-20-20-40', name: 'بلوك مصمت 20×20×40', groupName: 'بلوك مصمت', priceUnit: 'thousand_pieces' },
  // Interlock — price per m².
  { code: 'IL-P6-250-GR', name: 'انترلوك باركية 6 سم اجهاد 250 - رمادى', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P6-250-BK', name: 'انترلوك باركية 6 سم اجهاد 250 - اسود', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P6-250-RD', name: 'انترلوك باركية 6 سم اجهاد 250 - احمر', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P6-YL', name: 'انترلوك باركية 6 سم اصفر', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P8-350', name: 'انترلوك باركية 8 سم اجهاد 350', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P8-250-GR', name: 'انترلوك باركية 8×10×20 رمادى جهد 250', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P8-250-RD', name: 'انترلوك باركية 8×10×20 احمر جهد 250', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-P8-250-BK', name: 'انترلوك باركية 8×10×20 اسود جهد 250', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-H8', name: 'انترلوك سداسى 8 سم', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-H6', name: 'انترلوك سداسي 6 سم', groupName: 'انترلوك', priceUnit: 'm2' },
  { code: 'IL-I-16-20-8', name: 'انترلوك حرف I مقاس 16×20×8 لون رمادى', groupName: 'انترلوك', priceUnit: 'm2' },
  // Curbs and lintels: bought from other factories and resold, often on the same load.
  // Lintels are counted by piece (each purchase line states the piece length: متر، 170 سم، مترين).
  // Curbs: the file never states the unit; quantities are whole counts, equal on the purchase and the
  // sale of the same load. Counted as pieces until the supplier's invoice confirms it.
  { code: 'K-S', name: 'بلدورة صغيرة', groupName: 'بلدورة', priceUnit: 'piece', notes: CURB },
  { code: 'K-M', name: 'بلدورة وسط', groupName: 'بلدورة', priceUnit: 'piece', notes: CURB },
  { code: 'K-G', name: 'بلدورة جناين', groupName: 'بلدورة', priceUnit: 'piece', notes: CURB },
  { code: 'K-A', name: 'بلدورة عجالي', groupName: 'بلدورة', priceUnit: 'piece', notes: CURB },
  { code: 'L-1', name: 'عتب', groupName: 'عتب', priceUnit: 'piece', notes: 'بالقطعة: سطور الشراء تذكر طول كل قطعة. صنف مشترى ويعاد بيعه' },
  // Raw materials and services bought.
  { code: 'RM-CEM', name: 'اسمنت', groupName: 'اسمنت', priceUnit: 'ton', notes: INFERRED },
  { code: 'RM-CEM-BAG', name: 'اسمنت شكاير', groupName: 'اسمنت', priceUnit: 'ton', notes: INFERRED },
  { code: 'RM-CEM-S2', name: 'اسمنت سايلو 2', groupName: 'اسمنت', priceUnit: 'ton', notes: INFERRED },
  { code: 'RM-AGG', name: 'سن', groupName: 'سن', priceUnit: 'm3', notes: INFERRED },
  { code: 'RM-SAND', name: 'رمل', groupName: 'رمل', priceUnit: 'm3', notes: INFERRED },
  { code: 'PAL-W', name: 'بالتات خشب', groupName: 'بالتات خشب', priceUnit: 'piece' },
  { code: 'SV-TRANS', name: 'نقل', groupName: 'خدمات', priceUnit: 'trip' },
];

/**
 * Cash boxes and banks from the "COOD" movement list. The file has three of them written twice
 * with a trailing space (خزينة رئيسية، بنك اهلى، بنك cib); here each exists once.
 */
export const BASE_CASH: { name: string; groupName: string }[] = [
  { name: 'خزينة رئيسية', groupName: 'خزينة' },
  { name: 'البنك الافريقي', groupName: 'بنك' },
  { name: 'بنك saib', groupName: 'بنك' },
  { name: 'بنك اهلى', groupName: 'بنك' },
  { name: 'بنك cib', groupName: 'بنك' },
  { name: 'بنك . احمد زين', groupName: 'بنك' },
  { name: 'بنك . ا / ايهاب الملط', groupName: 'بنك' },
  { name: 'بنك ابو ظبي الاسلامي', groupName: 'بنك' },
];

export async function seedBase(url?: string) {
  const { db, sql } = createDb(url);
  await db.insert(items).values(BASE_ITEMS.map((i) => ({
    code: i.code, name: cleanName(i.name), nameKey: nameKey(i.name), groupName: i.groupName,
    priceUnit: i.priceUnit, piecesPerPallet: i.piecesPerPallet ?? null, notes: i.notes ?? '',
  }))).onConflictDoNothing();
  await db.insert(codes).values(BASE_CASH.map((c) => ({ kind: 'cash' as const, name: c.name, nameKey: nameKey(c.name), groupName: c.groupName })))
    .onConflictDoNothing();
  await db.insert(settings).values({ key: 'unbilled_alert_bp', value: '3000' }).onConflictDoNothing();
  // VAT rate confirmed by the factory owner: 14%.
  await db.insert(settings).values({ key: 'default_vat_bp', value: '1400' }).onConflictDoNothing();
  await sql.end();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await seedBase();
  console.log('base data seeded');
}
