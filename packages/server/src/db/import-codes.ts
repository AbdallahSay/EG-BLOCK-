/**
 * Imports the codes from the factory's current Excel file into the codes sheet, unifying names
 * that are written in more than one way. The file itself is read only and never changed.
 *
 *   npm run import:codes -w @egblock/server -- "<file.xlsx>" [--dry] [--report report.md]
 *
 * Taken from the "COOD" sheet: customers (with salesperson and mobiles), suppliers, accounts
 * (expenses / advances / custody) and cash boxes and banks (also as written in "ارصدة النقدية").
 * From the "المبيعات" sheet: places and drivers. Items are not created here: their units are fixed in seed.ts; any item name in the file
 * that is not in the items list is only listed in the report.
 *
 * Names that are the same after unification are imported once. Names that differ only by a space
 * are imported as they are and listed as "similar" for a person to decide in the codes sheet.
 */
import ExcelJS from 'exceljs';
import { writeFileSync } from 'node:fs';
import { cleanName, nameKey, findDuplicateGroups, normalizePhone, isValidMobile } from '@egblock/engine';
import { createDb } from './client';
import { customers, codes, items } from './schema';

type Val = string | number | null;

function cellValue(v: unknown): Val {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number') return v;
  if (v instanceof Date) return null;
  if (typeof v === 'object') {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: string };
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (o.result !== undefined) return cellValue(o.result);
    if (o.text !== undefined) return o.text;
  }
  return null;
}
const str = (v: Val) => (typeof v === 'string' ? v : typeof v === 'number' && v !== 0 ? String(v) : '');

interface Entry { name: string; variants: Set<string>; groupName?: string; rep?: string; phone1?: string | null; phone2?: string | null; count: number }

class Bucket {
  map = new Map<string, Entry>();
  add(raw: string, extra: Partial<Entry> = {}) {
    const name = cleanName(raw);
    const key = nameKey(name);
    if (!key || name === '0') return;
    const e = this.map.get(key) ?? { name, variants: new Set<string>(), count: 0 };
    e.variants.add(raw);
    e.count += 1;
    for (const [k, v] of Object.entries(extra)) if (v && !(e as unknown as Record<string, unknown>)[k]) (e as unknown as Record<string, unknown>)[k] = v;
    this.map.set(key, e);
  }
  get entries() { return [...this.map.values()]; }
  /** Groups whose spellings differed in the file but were unified on import. */
  get unified() { return this.entries.filter((e) => e.variants.size > 1); }
  get similar() { return findDuplicateGroups(this.entries.map((e, i) => ({ id: String(i), name: e.name }))).filter((g) => g.kind === 'similar'); }
}

export async function readCodes(path: string) {
  const out = {
    customer: new Bucket(), supplier: new Bucket(), account: new Bucket(), cash: new Bucket(),
    rep: new Bucket(), place: new Bucket(), driver: new Bucket(), itemNames: new Bucket(),
    badPhones: [] as { customer: string; phone: string }[],
  };
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, { worksheets: 'emit', sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', entries: 'ignore' } as never);
  for await (const ws of reader as unknown as AsyncIterable<AsyncIterable<{ number: number; values: unknown[] }> & { name: string }>) {
    if (ws.name === 'COOD') {
      for await (const row of ws) {
        if (row.number < 3) continue;
        const v = (col: number) => cellValue(row.values[col]);
        // C: movement list (contains the cash boxes and banks)
        const mv = str(v(3));
        if (/^(خزينة|خزينه|بنك|البنك)/.test(cleanName(mv))) out.cash.add(mv, { groupName: /^(خزينة|خزينه)/.test(cleanName(mv)) ? 'خزينة' : 'بنك' });
        // E/G: items and groups
        if (str(v(5))) out.itemNames.add(str(v(5)), { groupName: str(v(7)) });
        // I: suppliers
        if (str(v(9))) out.supplier.add(str(v(9)));
        // K: customers, L: salesperson, M/N: mobiles
        const cust = str(v(11));
        if (cust) {
          const phones = [v(13), v(14)].map((p) => normalizePhone(p));
          for (const p of phones) if (p && p.startsWith('01') && !isValidMobile(p)) out.badPhones.push({ customer: cleanName(cust), phone: p });
          const ok = phones.map((p) => (p && (!p.startsWith('01') || isValidMobile(p)) ? p : null));
          out.customer.add(cust, { rep: cleanName(str(v(12))), phone1: ok[0], phone2: ok[1] && ok[1] !== ok[0] ? ok[1] : null });
          if (str(v(12))) out.rep.add(str(v(12)));
        }
        // O/P: accounts and their direction
        const acc = str(v(15));
        const dir = cleanName(str(v(16)));
        if (acc && ['مصروفات', 'سلف', 'عهد'].includes(dir)) out.account.add(acc, { groupName: dir });
      }
    } else if (ws.name === 'المبيعات') {
      for await (const row of ws) {
        if (row.number < 4) continue;
        const v = (col: number) => cellValue(row.values[col]);
        if (str(v(13))) out.driver.add(str(v(13)));
        if (str(v(15))) out.place.add(str(v(15)));
      }
    } else if (ws.name === 'ارصدة النقدية') {
      // The cash balances report shows how the movements were actually written.
      for await (const row of ws) {
        const first = row.values.map(cellValue).find((x) => typeof x === 'string') as string | undefined;
        if (first && /^(خزينة|خزينه|بنك|البنك)/.test(cleanName(first))) out.cash.add(first, { groupName: /^(خزينة|خزينه)/.test(cleanName(first)) ? 'خزينة' : 'بنك' });
      }
    } else {
      // Other sheets are not needed; drain them quickly.
      for await (const _ of ws) { void _; }
    }
  }
  return out;
}

function report(data: Awaited<ReturnType<typeof readCodes>>, unknownItems: string[], dry: boolean): string {
  const L: string[] = [];
  const labels: [keyof typeof data, string][] = [
    ['customer', 'العملاء'], ['supplier', 'الموردين'], ['cash', 'الخزن والبنوك'], ['account', 'الحسابات'],
    ['rep', 'المسئولين'], ['place', 'الأماكن'], ['driver', 'السائقين'],
  ];
  L.push(`# تقرير استيراد الأكواد من ملف Excel${dry ? ' (تجربة بدون حفظ)' : ''}`, '');
  L.push('| القائمة | أسماء في الملف | بعد التوحيد | أسماء وُحدت | متشابهة تحتاج قرار |', '|---|---|---|---|---|');
  for (const [k, label] of labels) {
    const b = data[k] as Bucket;
    const raw = b.entries.reduce((n, e) => n + e.variants.size, 0);
    L.push(`| ${label} | ${raw} | ${b.entries.length} | ${b.unified.length} | ${b.similar.length} |`);
  }
  for (const [k, label] of labels) {
    const b = data[k] as Bucket;
    if (b.unified.length === 0 && b.similar.length === 0) continue;
    L.push('', `## ${label}`);
    if (b.unified.length) {
      L.push('', '**وُحدت تلقائيًا (نفس الاسم بمسافات أو شكل حرف مختلف):**');
      for (const e of b.unified) L.push(`- «${e.name}» ← ${[...e.variants].map((x) => `«${x}»`).join('، ')}`);
    }
    if (b.similar.length) {
      L.push('', '**متشابهة (تختلف في مسافة داخل الاسم) — تُراجع في شيت الأكواد:**');
      for (const g of b.similar) L.push(`- ${g.codes.map((c) => `«${c.name}»`).join('، ')}`);
    }
  }
  if (data.badPhones.length) {
    L.push('', '## أرقام موبايل غير صحيحة (لم تُستورد)');
    for (const p of data.badPhones) L.push(`- ${p.customer}: ${p.phone}`);
  }
  if (unknownItems.length) {
    L.push('', '## أسماء في قائمة الأصناف غير موجودة في الأصناف المعرفة (لم تُضف — وحدتها غير معروفة)');
    for (const n of unknownItems) L.push(`- «${n}»`);
  }
  return L.join('\n') + '\n';
}

async function main() {
  const args = process.argv.slice(2);
  const path = args.find((a) => !a.startsWith('--'));
  if (!path) throw new Error('اكتب مسار ملف Excel');
  const dry = args.includes('--dry');
  const ri = args.indexOf('--report');
  const reportPath = ri >= 0 ? args[ri + 1] : null;

  const data = await readCodes(path);
  const { db, sql } = createDb();
  const known = new Set((await db.select({ k: items.nameKey }).from(items)).map((r) => r.k));
  const unknownItems = data.itemNames.entries.filter((e) => !known.has(nameKey(e.name))).map((e) => e.name);

  if (!dry) {
    await db.transaction(async (tx) => {
      for (const e of data.customer.entries) {
        await tx.insert(customers).values({ name: e.name, nameKey: nameKey(e.name), rep: e.rep ?? '', phone1: e.phone1 ?? null, phone2: e.phone2 ?? null })
          .onConflictDoNothing();
      }
      const kinds = ['supplier', 'cash', 'account', 'rep', 'place', 'driver'] as const;
      for (const kind of kinds) {
        for (const e of (data[kind] as Bucket).entries) {
          await tx.insert(codes).values({ kind, name: e.name, nameKey: nameKey(e.name), groupName: e.groupName ?? '' }).onConflictDoNothing();
        }
      }
    });
  }
  await sql.end();
  const text = report(data, unknownItems, dry);
  if (reportPath) writeFileSync(reportPath, text);
  console.log(text);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
