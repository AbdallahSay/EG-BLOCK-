/**
 * The codes sheet: one place to add and correct customers, suppliers, items, cash boxes and
 * banks, accounts, salespeople, places and drivers. Names are unified with the engine's nameKey,
 * so the same name written with extra spaces or another letter form cannot be added twice.
 */
import { and, asc, eq, inArray, ne, count, sql as dsql } from 'drizzle-orm';
import {
  nameKey, cleanName, findDuplicateGroups, normalizePhone, isValidMobile, PRICE_UNITS, type PriceUnit,
} from '@egblock/engine';
import type { Db } from './db/client';
import {
  customers, items, codes, nameAliases, projects, supplyOrders, supplyOrderLines, deliveries, invoiceLines, contacts,
} from './db/schema';
import { AppError } from './service';

export const CODE_KINDS = ['customer', 'item', 'supplier', 'cash', 'account', 'rep', 'place', 'driver'] as const;
export type CodeKind = (typeof CODE_KINDS)[number];
type SimpleKind = Exclude<CodeKind, 'customer' | 'item'>;

export const KIND_LABELS: Record<CodeKind, string> = {
  customer: 'العملاء', item: 'الأصناف', supplier: 'الموردين', cash: 'الخزن والبنوك',
  account: 'الحسابات', rep: 'المسئولين', place: 'الأماكن', driver: 'السائقين',
};
const SINGULAR: Record<CodeKind, string> = {
  customer: 'العميل', item: 'الصنف', supplier: 'المورد', cash: 'الخزنة / البنك',
  account: 'الحساب', rep: 'المسئول', place: 'المكان', driver: 'السائق',
};

/** Choices allowed in the group column, where the Excel file had a fixed list. */
export const GROUP_CHOICES: Partial<Record<CodeKind, string[]>> = {
  cash: ['خزينة', 'بنك'],
  account: ['مصروفات', 'سلف', 'عهد'],
};

export interface CodeRow {
  id: string; kind: CodeKind; code: string; name: string; groupName: string;
  phone1: string | null; phone2: string | null; rep: string; notes: string; active: boolean;
  priceUnit?: PriceUnit; piecesPerPallet?: number | null;
  /** How many documents use this code (projects, orders, lines ...). */
  uses: number;
}

export interface CodeInput {
  name?: string; code?: string; groupName?: string; phone1?: string | null; phone2?: string | null;
  rep?: string; notes?: string; active?: boolean; priceUnit?: string; piecesPerPallet?: number | string | null;
}

function phoneOrNull(v: string | null | undefined, label: string): string | null | undefined {
  if (v === undefined) return undefined;
  const p = normalizePhone(v);
  if (p === null) return null;
  if (p.startsWith('01') && !isValidMobile(p)) throw new AppError(422, `${label}: رقم الموبايل غير صحيح`);
  return p;
}

function pallet(v: number | string | null | undefined): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  if (!Number.isInteger(n) || n <= 0) throw new AppError(422, 'عدد القطع في البالتة غير صحيح');
  return n;
}

export function createCodesService(db: Db) {
  async function aliasTarget(kind: CodeKind, key: string) {
    const a = await db.query.nameAliases.findFirst({ where: and(eq(nameAliases.kind, kind), eq(nameAliases.aliasKey, key)) });
    return a?.targetId ?? null;
  }

  /** Refuses a name that already exists under another spelling (or was merged into another code). */
  async function assertFree(kind: CodeKind, name: string, exceptId?: string) {
    const key = nameKey(name);
    if (!key) throw new AppError(422, `اسم ${SINGULAR[kind]} مطلوب`);
    let existing: { id: string; name: string } | undefined;
    if (kind === 'customer') {
      existing = await db.query.customers.findFirst({ where: exceptId ? and(eq(customers.nameKey, key), ne(customers.id, exceptId)) : eq(customers.nameKey, key) });
    } else if (kind === 'item') {
      existing = await db.query.items.findFirst({ where: exceptId ? and(eq(items.nameKey, key), ne(items.id, exceptId)) : eq(items.nameKey, key) });
    } else {
      existing = await db.query.codes.findFirst({
        where: exceptId ? and(eq(codes.kind, kind), eq(codes.nameKey, key), ne(codes.id, exceptId)) : and(eq(codes.kind, kind), eq(codes.nameKey, key)),
      });
    }
    if (existing) throw new AppError(409, `${SINGULAR[kind]} موجود بالفعل باسم «${existing.name}»`, { existingId: existing.id });
    const target = await aliasTarget(kind, key);
    if (target && target !== exceptId) throw new AppError(409, `هذا الاسم تم توحيده من قبل مع ${SINGULAR[kind]} آخر`, { existingId: target });
    return key;
  }

  async function usage(kind: CodeKind, ids: string[]): Promise<Map<string, number>> {
    const m = new Map<string, number>();
    if (ids.length === 0) return m;
    const add = (rows: { id: string; n: number }[]) => rows.forEach((r) => m.set(r.id, (m.get(r.id) ?? 0) + Number(r.n)));
    if (kind === 'customer') {
      add(await db.select({ id: projects.customerId, n: count() }).from(projects).where(inArray(projects.customerId, ids)).groupBy(projects.customerId));
      add(await db.select({ id: supplyOrders.customerId, n: count() }).from(supplyOrders).where(inArray(supplyOrders.customerId, ids)).groupBy(supplyOrders.customerId));
    } else if (kind === 'item') {
      add(await db.select({ id: supplyOrderLines.itemId, n: count() }).from(supplyOrderLines).where(inArray(supplyOrderLines.itemId, ids)).groupBy(supplyOrderLines.itemId));
      add(await db.select({ id: deliveries.itemId, n: count() }).from(deliveries).where(inArray(deliveries.itemId, ids)).groupBy(deliveries.itemId));
    }
    return m;
  }

  async function list(kind: CodeKind): Promise<{ rows: CodeRow[]; groups: ReturnType<typeof findDuplicateGroups<CodeRow>> }> {
    let rows: Omit<CodeRow, 'uses'>[];
    if (kind === 'customer') {
      const r = await db.select().from(customers).orderBy(asc(customers.name));
      rows = r.map((c) => ({ id: c.id, kind, code: '', name: c.name, groupName: '', phone1: c.phone1, phone2: c.phone2, rep: c.rep, notes: c.notes, active: c.active }));
    } else if (kind === 'item') {
      const r = await db.select().from(items).orderBy(asc(items.groupName), asc(items.code));
      rows = r.map((x) => ({ id: x.id, kind, code: x.code, name: x.name, groupName: x.groupName, phone1: null, phone2: null, rep: '', notes: x.notes, active: x.active, priceUnit: x.priceUnit, piecesPerPallet: x.piecesPerPallet }));
    } else {
      const r = await db.select().from(codes).where(eq(codes.kind, kind)).orderBy(asc(codes.groupName), asc(codes.name));
      rows = r.map((x) => ({ id: x.id, kind, code: '', name: x.name, groupName: x.groupName, phone1: x.phone1, phone2: x.phone2, rep: '', notes: x.notes, active: x.active }));
    }
    const uses = await usage(kind, rows.map((r) => r.id));
    const full = rows.map((r) => ({ ...r, uses: uses.get(r.id) ?? 0 }));
    return { rows: full, groups: findDuplicateGroups(full) };
  }

  async function nextItemCode(): Promise<string> {
    const [{ n }] = await db.select({ n: count() }).from(items);
    for (let i = Number(n) + 1; ; i++) {
      const code = `I-${String(i).padStart(3, '0')}`;
      if (!(await db.query.items.findFirst({ where: eq(items.code, code) }))) return code;
    }
  }

  async function create(kind: CodeKind, input: CodeInput) {
    const name = cleanName(input.name ?? '');
    const key = await assertFree(kind, name);
    const phone1 = phoneOrNull(input.phone1, 'موبايل 1') ?? null;
    const phone2 = phoneOrNull(input.phone2, 'موبايل 2') ?? null;
    if (kind === 'customer') {
      const [row] = await db.insert(customers).values({ name, nameKey: key, phone1, phone2, rep: cleanName(input.rep ?? ''), notes: input.notes?.trim() ?? '' }).returning();
      return row;
    }
    if (kind === 'item') {
      const unit = (input.priceUnit ?? '') as PriceUnit;
      if (!PRICE_UNITS.includes(unit)) throw new AppError(422, 'اختر وحدة السعر');
      const code = cleanName(input.code ?? '') || (await nextItemCode());
      if (await db.query.items.findFirst({ where: eq(items.code, code) })) throw new AppError(409, `الكود ${code} مستخدم لصنف آخر`);
      const [row] = await db.insert(items).values({
        code, name, nameKey: key, groupName: cleanName(input.groupName ?? ''), priceUnit: unit,
        piecesPerPallet: pallet(input.piecesPerPallet) ?? null, notes: input.notes?.trim() ?? '',
      }).returning();
      return row;
    }
    const groupName = cleanName(input.groupName ?? '');
    const choices = GROUP_CHOICES[kind];
    if (choices && groupName && !choices.includes(groupName)) throw new AppError(422, `النوع يكون: ${choices.join(' أو ')}`);
    const [row] = await db.insert(codes).values({ kind: kind as SimpleKind, name, nameKey: key, groupName, phone1, phone2, notes: input.notes?.trim() ?? '' }).returning();
    return row;
  }

  async function update(kind: CodeKind, id: string, input: CodeInput) {
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const name = cleanName(input.name);
      patch.name = name;
      patch.nameKey = await assertFree(kind, name, id);
    }
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.active !== undefined) patch.active = input.active;
    if (kind !== 'item') {
      const p1 = phoneOrNull(input.phone1, 'موبايل 1'); if (p1 !== undefined) patch.phone1 = p1;
      const p2 = phoneOrNull(input.phone2, 'موبايل 2'); if (p2 !== undefined) patch.phone2 = p2;
    }
    if (kind === 'customer') {
      if (input.rep !== undefined) patch.rep = cleanName(input.rep);
      const [row] = await db.update(customers).set(patch).where(eq(customers.id, id)).returning();
      if (!row) throw new AppError(404, 'العميل غير موجود');
      return row;
    }
    if (input.groupName !== undefined) {
      const g = cleanName(input.groupName);
      const choices = GROUP_CHOICES[kind];
      if (choices && g && !choices.includes(g)) throw new AppError(422, `النوع يكون: ${choices.join(' أو ')}`);
      patch.groupName = g;
    }
    if (kind === 'item') {
      if (input.code !== undefined) {
        const code = cleanName(input.code);
        if (!code) throw new AppError(422, 'الكود مطلوب');
        const other = await db.query.items.findFirst({ where: and(eq(items.code, code), ne(items.id, id)) });
        if (other) throw new AppError(409, `الكود ${code} مستخدم للصنف «${other.name}»`);
        patch.code = code;
      }
      if (input.priceUnit !== undefined) {
        if (!PRICE_UNITS.includes(input.priceUnit as PriceUnit)) throw new AppError(422, 'وحدة السعر غير صحيحة');
        const [{ n }] = await db.select({ n: count() }).from(supplyOrderLines).where(eq(supplyOrderLines.itemId, id));
        const current = await db.query.items.findFirst({ where: eq(items.id, id) });
        if (current && current.priceUnit !== input.priceUnit && Number(n) > 0) throw new AppError(409, 'لا يمكن تغيير وحدة صنف مستخدم في أوامر توريد');
        patch.priceUnit = input.priceUnit;
      }
      const pp = pallet(input.piecesPerPallet); if (pp !== undefined) patch.piecesPerPallet = pp;
      const [row] = await db.update(items).set(patch).where(eq(items.id, id)).returning();
      if (!row) throw new AppError(404, 'الصنف غير موجود');
      return row;
    }
    const [row] = await db.update(codes).set(patch).where(and(eq(codes.id, id), eq(codes.kind, kind as SimpleKind))).returning();
    if (!row) throw new AppError(404, `${SINGULAR[kind]} غير موجود`);
    return row;
  }

  /**
   * Unifies two codes: everything recorded on `fromId` moves to `intoId`, and the old spelling
   * is kept as an alias of `intoId`. Done by a person from the codes sheet, never automatically.
   */
  async function merge(kind: CodeKind, fromId: string, intoId: string) {
    if (fromId === intoId) throw new AppError(422, 'اختر اسمين مختلفين');
    return db.transaction(async (tx) => {
      let fromName: string;
      if (kind === 'customer') {
        const [from, into] = await Promise.all([
          tx.query.customers.findFirst({ where: eq(customers.id, fromId) }),
          tx.query.customers.findFirst({ where: eq(customers.id, intoId) }),
        ]);
        if (!from || !into) throw new AppError(404, 'العميل غير موجود');
        fromName = from.name;
        // Projects with the same name under both customers become one project.
        const [fromProjects, intoProjects] = await Promise.all([
          tx.select().from(projects).where(eq(projects.customerId, fromId)),
          tx.select().from(projects).where(eq(projects.customerId, intoId)),
        ]);
        for (const p of fromProjects) {
          const twin = intoProjects.find((q) => nameKey(q.name) === nameKey(p.name));
          if (twin) {
            await tx.update(supplyOrders).set({ projectId: twin.id }).where(eq(supplyOrders.projectId, p.id));
            await tx.update(contacts).set({ projectId: twin.id }).where(eq(contacts.projectId, p.id));
            if (!twin.location && p.location) await tx.update(projects).set({ location: p.location }).where(eq(projects.id, twin.id));
            await tx.delete(projects).where(eq(projects.id, p.id));
          } else {
            await tx.update(projects).set({ customerId: intoId }).where(eq(projects.id, p.id));
          }
        }
        await tx.update(supplyOrders).set({ customerId: intoId }).where(eq(supplyOrders.customerId, fromId));
        await tx.update(contacts).set({ customerId: intoId }).where(eq(contacts.customerId, fromId));
        await tx.update(customers).set({
          phone1: into.phone1 ?? from.phone1, phone2: into.phone2 ?? (into.phone1 ? from.phone1 : from.phone2) ?? null,
          rep: into.rep || from.rep, notes: [into.notes, from.notes].filter(Boolean).join(' — '),
        }).where(eq(customers.id, intoId));
        await tx.delete(customers).where(eq(customers.id, fromId));
      } else if (kind === 'item') {
        const [from, into] = await Promise.all([
          tx.query.items.findFirst({ where: eq(items.id, fromId) }),
          tx.query.items.findFirst({ where: eq(items.id, intoId) }),
        ]);
        if (!from || !into) throw new AppError(404, 'الصنف غير موجود');
        if (from.priceUnit !== into.priceUnit) throw new AppError(409, 'لا يمكن توحيد صنفين بوحدتين مختلفتين');
        const clash = await tx.execute(dsql`
          select 1 from ${supplyOrderLines} a join ${supplyOrderLines} b on a.order_id = b.order_id
          where a.item_id = ${fromId} and b.item_id = ${intoId} limit 1`);
        if (clash.length) throw new AppError(409, 'الصنفان موجودان في نفس أمر التوريد؛ عدّل الأمر أولًا');
        fromName = from.name;
        await tx.update(supplyOrderLines).set({ itemId: intoId }).where(eq(supplyOrderLines.itemId, fromId));
        await tx.update(deliveries).set({ itemId: intoId }).where(eq(deliveries.itemId, fromId));
        await tx.update(invoiceLines).set({ itemId: intoId }).where(eq(invoiceLines.itemId, fromId));
        await tx.delete(items).where(eq(items.id, fromId));
      } else {
        const [from, into] = await Promise.all([
          tx.query.codes.findFirst({ where: and(eq(codes.id, fromId), eq(codes.kind, kind as SimpleKind)) }),
          tx.query.codes.findFirst({ where: and(eq(codes.id, intoId), eq(codes.kind, kind as SimpleKind)) }),
        ]);
        if (!from || !into) throw new AppError(404, `${SINGULAR[kind]} غير موجود`);
        fromName = from.name;
        await tx.update(codes).set({
          phone1: into.phone1 ?? from.phone1, phone2: into.phone2 ?? from.phone2,
          groupName: into.groupName || from.groupName, notes: [into.notes, from.notes].filter(Boolean).join(' — '),
        }).where(eq(codes.id, intoId));
        await tx.delete(codes).where(eq(codes.id, fromId));
      }
      await tx.update(nameAliases).set({ targetId: intoId }).where(and(eq(nameAliases.kind, kind), eq(nameAliases.targetId, fromId)));
      await tx.insert(nameAliases).values({ kind, alias: fromName, aliasKey: nameKey(fromName), targetId: intoId })
        .onConflictDoUpdate({ target: [nameAliases.kind, nameAliases.aliasKey], set: { targetId: intoId } });
      return { mergedInto: intoId, alias: fromName };
    });
  }

  /** Counts for the indicator bar above the codes sheet. */
  async function summary() {
    const out: Record<string, { total: number; active: number; duplicateGroups: number; similarGroups: number; missingPhone?: number }> = {};
    for (const kind of CODE_KINDS) {
      const { rows, groups } = await list(kind);
      out[kind] = {
        total: rows.length,
        active: rows.filter((r) => r.active).length,
        duplicateGroups: groups.filter((g) => g.kind === 'same').length,
        similarGroups: groups.filter((g) => g.kind === 'similar').length,
        ...(kind === 'customer' || kind === 'supplier' ? { missingPhone: rows.filter((r) => !r.phone1 && !r.phone2).length } : {}),
      };
    }
    return out;
  }

  async function resolve(kind: CodeKind, name: string) {
    const key = nameKey(name);
    const table = kind === 'customer' ? customers : kind === 'item' ? items : null;
    if (table) {
      const row = await db.select({ id: table.id }).from(table).where(eq(table.nameKey, key)).limit(1);
      if (row[0]) return row[0].id;
    } else {
      const row = await db.select({ id: codes.id }).from(codes).where(and(eq(codes.kind, kind as SimpleKind), eq(codes.nameKey, key))).limit(1);
      if (row[0]) return row[0].id;
    }
    return aliasTarget(kind, key);
  }

  return { list, create, update, merge, summary, resolve };
}

export type CodesService = ReturnType<typeof createCodesService>;
