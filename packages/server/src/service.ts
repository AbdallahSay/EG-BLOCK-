import { and, asc, desc, eq, ilike, inArray, or, sql as dsql, count } from 'drizzle-orm';
import {
  computeOrderStatus, checkDelivery, validateOrderLines, parseQty, parseMoney,
  DEFAULT_POLICY, type SupplyOrderPolicy, type OrderStatus,
} from '@egblock/engine';
import type { Db } from './db/client';
import { customers, projects, items, supplyOrders, supplyOrderLines, deliveries, invoiceLines, settings } from './db/schema';

export class AppError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export interface LineIn { itemId: string; qty: string | number; unitPrice: string | number }

function parseLine(l: LineIn, index: number) {
  const qty = parseQty(l.qty);
  const unitPrice = parseMoney(l.unitPrice);
  if (qty === null) throw new AppError(422, `السطر ${index + 1}: الكمية غير صحيحة`);
  if (unitPrice === null) throw new AppError(422, `السطر ${index + 1}: سعر الوحدة غير صحيح`);
  return { itemId: l.itemId, qty, unitPrice };
}

export function createService(db: Db) {
  async function policy(): Promise<SupplyOrderPolicy> {
    const row = await db.query.settings.findFirst({ where: eq(settings.key, 'unbilled_alert_bp') });
    return row ? { unbilledAlertBp: Number(row.value) } : DEFAULT_POLICY;
  }

  async function defaultVatBp(): Promise<number> {
    const row = await db.query.settings.findFirst({ where: eq(settings.key, 'default_vat_bp') });
    return row ? Number(row.value) : 1400;
  }

  async function itemNames(): Promise<(id: string) => string> {
    const rows = await db.select({ id: items.id, name: items.name }).from(items);
    const m = new Map(rows.map((r) => [r.id, r.name]));
    return (id) => m.get(id) ?? 'صنف غير معروف';
  }

  /** Loads lines, deliveries and invoices for many orders in three queries. */
  async function loadMovements(orderIds: string[]) {
    if (orderIds.length === 0) return { lines: [], dels: [], invs: [] };
    const [lines, dels, invs] = await Promise.all([
      db.select().from(supplyOrderLines).where(inArray(supplyOrderLines.orderId, orderIds)).orderBy(asc(supplyOrderLines.position)),
      db.select().from(deliveries).where(inArray(deliveries.orderId, orderIds)).orderBy(asc(deliveries.deliveryDate), asc(deliveries.serialNo)),
      db.select().from(invoiceLines).where(inArray(invoiceLines.orderId, orderIds)),
    ]);
    return { lines, dels, invs };
  }

  const withBasis = (pol: SupplyOrderPolicy, o: { pricesIncludeVat: boolean; vatBp: number }): SupplyOrderPolicy =>
    ({ ...pol, pricesIncludeVat: o.pricesIncludeVat, vatBp: o.vatBp });

  async function orderBasis(orderId: string) {
    const o = await db.query.supplyOrders.findFirst({ where: eq(supplyOrders.id, orderId) });
    if (!o) throw new AppError(404, 'أمر التوريد غير موجود');
    return o;
  }

  async function statusOf(orderId: string) {
    const [o, pol, names, { lines, dels, invs }] = await Promise.all([orderBasis(orderId), policy(), itemNames(), loadMovements([orderId])]);
    const status = computeOrderStatus(lines, dels, invs, withBasis(pol, o), names);
    return { lines, dels, invs, status };
  }

  return {
    policy,

    async lookups() {
      const [c, p, i] = await Promise.all([
        db.select().from(customers).orderBy(asc(customers.name)),
        db.select().from(projects).orderBy(asc(projects.name)),
        db.select().from(items).where(eq(items.active, true)).orderBy(asc(items.code)),
      ]);
      return { customers: c, projects: p, items: i, policy: await policy() };
    },

    async createCustomer(name: string) {
      const n = name.trim();
      if (!n) throw new AppError(422, 'اسم العميل مطلوب');
      const existing = await db.query.customers.findFirst({ where: eq(customers.name, n) });
      if (existing) return existing;
      const [row] = await db.insert(customers).values({ name: n }).returning();
      return row;
    },

    async createProject(customerId: string, name: string, location: string) {
      const n = name.trim();
      if (!n) throw new AppError(422, 'اسم المشروع مطلوب');
      const existing = await db.query.projects.findFirst({ where: and(eq(projects.customerId, customerId), eq(projects.name, n)) });
      if (existing) return existing;
      const [row] = await db.insert(projects).values({ customerId, name: n, location: location.trim() }).returning();
      return row;
    },

    async updateProjectLocation(id: string, location: string) {
      const [row] = await db.update(projects).set({ location: location.trim() }).where(eq(projects.id, id)).returning();
      if (!row) throw new AppError(404, 'المشروع غير موجود');
      return row;
    },

    async listOrders(opts: { q?: string; filter?: 'open' | 'closed' | 'alert' | 'all'; page?: number; pageSize?: number }) {
      const pageSize = Math.min(opts.pageSize ?? 50, 200);
      const page = Math.max(opts.page ?? 1, 1);
      const conds = [];
      if (opts.q) {
        const like = `%${opts.q}%`;
        conds.push(or(ilike(customers.name, like), ilike(projects.name, like), ilike(projects.location, like),
          ilike(supplyOrders.customerRef, like), ilike(supplyOrders.statement, like),
          dsql`${supplyOrders.serialNo}::text = ${opts.q}`));
      }
      if (opts.filter === 'open') conds.push(eq(supplyOrders.closed, false));
      if (opts.filter === 'closed') conds.push(eq(supplyOrders.closed, true));
      const where = conds.length ? and(...conds) : undefined;

      const base = db
        .select({
          id: supplyOrders.id, serialNo: supplyOrders.serialNo, orderDate: supplyOrders.orderDate,
          customerId: supplyOrders.customerId, customerName: customers.name,
          projectId: supplyOrders.projectId, projectName: projects.name, location: projects.location,
          customerRef: supplyOrders.customerRef, statement: supplyOrders.statement, notes: supplyOrders.notes,
          closed: supplyOrders.closed,
          pricesIncludeVat: supplyOrders.pricesIncludeVat, vatBp: supplyOrders.vatBp,
        })
        .from(supplyOrders)
        .innerJoin(customers, eq(customers.id, supplyOrders.customerId))
        .innerJoin(projects, eq(projects.id, supplyOrders.projectId))
        .where(where)
        .orderBy(desc(supplyOrders.orderDate), desc(supplyOrders.serialNo));

      // The "alert" filter depends on computed status, so it is applied after computing.
      const rows = opts.filter === 'alert' ? await base : await base.limit(pageSize).offset((page - 1) * pageSize);
      const [{ total }] = opts.filter === 'alert'
        ? [{ total: rows.length }]
        : await db.select({ total: count() }).from(supplyOrders)
            .innerJoin(customers, eq(customers.id, supplyOrders.customerId))
            .innerJoin(projects, eq(projects.id, supplyOrders.projectId)).where(where);

      const [pol, names, mv] = await Promise.all([policy(), itemNames(), loadMovements(rows.map((r) => r.id))]);
      let result = rows.map((r) => {
        const status = computeOrderStatus(
          mv.lines.filter((l) => l.orderId === r.id),
          mv.dels.filter((d) => d.orderId === r.id),
          mv.invs.filter((i) => i.orderId === r.id),
          withBasis(pol, r), names,
        );
        return { ...r, lineCount: mv.lines.filter((l) => l.orderId === r.id).length, summary: summarize(status) };
      });
      let resultTotal = total;
      if (opts.filter === 'alert') {
        result = result.filter((r) => r.summary.alerts.length > 0);
        resultTotal = result.length;
        result = result.slice((page - 1) * pageSize, page * pageSize);
      }
      return { rows: result, total: resultTotal, page, pageSize };
    },

    /** Indicators shown above the screen, computed over all open orders. */
    async kpis() {
      const open = await db.select({ id: supplyOrders.id, pricesIncludeVat: supplyOrders.pricesIncludeVat, vatBp: supplyOrders.vatBp })
        .from(supplyOrders).where(eq(supplyOrders.closed, false));
      const ids = open.map((o) => o.id);
      const [pol, names, mv] = await Promise.all([policy(), itemNames(), loadMovements(ids)]);
      const k = { openOrders: ids.length, orderedValue: 0, deliveredValue: 0, remainingValue: 0, unbilledValue: 0, alertOrders: 0, unbilledOrders: 0 };
      for (const o of open) {
        const id = o.id;
        const s = computeOrderStatus(
          mv.lines.filter((l) => l.orderId === id), mv.dels.filter((d) => d.orderId === id), mv.invs.filter((i) => i.orderId === id),
          withBasis(pol, o), names);
        k.orderedValue += s.orderedValue; k.deliveredValue += s.deliveredValue;
        k.remainingValue += s.remainingValue; k.unbilledValue += s.unbilledValue;
        if (s.alerts.length) k.alertOrders += 1;
        if (s.alerts.some((a) => a.code === 'UNBILLED_THRESHOLD')) k.unbilledOrders += 1;
      }
      return { ...k, unbilledAlertBp: pol.unbilledAlertBp };
    },

    async getOrder(id: string) {
      const order = await db.query.supplyOrders.findFirst({ where: eq(supplyOrders.id, id) });
      if (!order) throw new AppError(404, 'أمر التوريد غير موجود');
      const { lines, dels, invs, status } = await statusOf(id);
      return {
        order,
        lines: lines.map((l) => ({
          ...l,
          deliveryCount: dels.filter((d) => d.itemId === l.itemId).length,
        })),
        deliveries: dels,
        invoices: invs,
        status,
      };
    },

    async createOrder(input: {
      orderDate: string; customerId: string; projectId: string;
      customerRef?: string; statement?: string; notes?: string; lines: LineIn[];
      pricesIncludeVat?: boolean; vatBp?: number;
    }) {
      const project = await db.query.projects.findFirst({ where: eq(projects.id, input.projectId) });
      if (!project || project.customerId !== input.customerId) throw new AppError(422, 'المشروع لا يخص هذا العميل');
      const lines = input.lines.map(parseLine);
      const errors = validateOrderLines(lines);
      if (errors.length) throw new AppError(422, errors[0].message, errors);
      return db.transaction(async (tx) => {
        const [order] = await tx.insert(supplyOrders).values({
          orderDate: input.orderDate, customerId: input.customerId, projectId: input.projectId,
          customerRef: input.customerRef?.trim() ?? '', statement: input.statement?.trim() ?? '', notes: input.notes?.trim() ?? '',
          pricesIncludeVat: input.pricesIncludeVat ?? false, vatBp: input.vatBp ?? (await defaultVatBp()),
        }).returning();
        if (lines.length) {
          await tx.insert(supplyOrderLines).values(lines.map((l, i) => ({ ...l, orderId: order.id, position: i })));
        }
        return order;
      });
    },

    async updateOrder(id: string, patch: Partial<{ orderDate: string; customerRef: string; statement: string; notes: string; closed: boolean; pricesIncludeVat: boolean; vatBp: number }>) {
      const [row] = await db.update(supplyOrders).set({ ...patch, updatedAt: new Date() }).where(eq(supplyOrders.id, id)).returning();
      if (!row) throw new AppError(404, 'أمر التوريد غير موجود');
      return row;
    },

    async addLine(orderId: string, input: LineIn) {
      const line = parseLine(input, 0);
      const existing = await db.select().from(supplyOrderLines).where(eq(supplyOrderLines.orderId, orderId));
      const errors = validateOrderLines([...existing, line]);
      if (errors.length) throw new AppError(422, errors[0].message, errors);
      const [row] = await db.insert(supplyOrderLines).values({ ...line, orderId, position: existing.length }).returning();
      return row;
    },

    async updateLine(orderId: string, lineId: string, input: Partial<LineIn>) {
      const line = await db.query.supplyOrderLines.findFirst({ where: and(eq(supplyOrderLines.id, lineId), eq(supplyOrderLines.orderId, orderId)) });
      if (!line) throw new AppError(404, 'السطر غير موجود');
      const [{ n }] = await db.select({ n: count() }).from(deliveries)
        .where(and(eq(deliveries.orderId, orderId), eq(deliveries.itemId, line.itemId)));
      const next = {
        itemId: input.itemId ?? line.itemId,
        qty: input.qty !== undefined ? parseQty(input.qty) : line.qty,
        unitPrice: input.unitPrice !== undefined ? parseMoney(input.unitPrice) : line.unitPrice,
      };
      if (next.qty === null || next.unitPrice === null) throw new AppError(422, 'قيمة غير صحيحة');
      if (n > 0 && next.itemId !== line.itemId) throw new AppError(409, 'لا يمكن تغيير الصنف بعد التوريد عليه');
      const others = await db.select().from(supplyOrderLines).where(eq(supplyOrderLines.orderId, orderId));
      const errors = validateOrderLines(others.map((o) => (o.id === lineId ? { ...o, ...next } : o)) as never);
      if (errors.length) throw new AppError(422, errors[0].message, errors);
      const [row] = await db.update(supplyOrderLines).set(next as { itemId: string; qty: number; unitPrice: number })
        .where(eq(supplyOrderLines.id, lineId)).returning();
      return row;
    },

    async deleteLine(orderId: string, lineId: string) {
      const line = await db.query.supplyOrderLines.findFirst({ where: and(eq(supplyOrderLines.id, lineId), eq(supplyOrderLines.orderId, orderId)) });
      if (!line) throw new AppError(404, 'السطر غير موجود');
      const [{ n }] = await db.select({ n: count() }).from(deliveries)
        .where(and(eq(deliveries.orderId, orderId), eq(deliveries.itemId, line.itemId)));
      if (n > 0) throw new AppError(409, 'لا يمكن حذف صنف تم التوريد عليه');
      await db.delete(supplyOrderLines).where(eq(supplyOrderLines.id, lineId));
    },

    /** Open orders for a project, newest first — used by the sales daybook to link a delivery. */
    async openOrdersForProject(projectId: string) {
      return db.select().from(supplyOrders)
        .where(and(eq(supplyOrders.projectId, projectId), eq(supplyOrders.closed, false)))
        .orderBy(desc(supplyOrders.orderDate));
    },

    async checkDelivery(orderId: string, input: { itemId: string; qty: string | number; unitPrice: string | number }) {
      const qty = parseQty(input.qty);
      const unitPrice = parseMoney(input.unitPrice);
      if (qty === null || qty <= 0 || unitPrice === null) throw new AppError(422, 'الكمية أو السعر غير صحيح');
      const [o, pol, names, { lines, dels, invs }] = await Promise.all([orderBasis(orderId), policy(), itemNames(), loadMovements([orderId])]);
      const result = checkDelivery(lines, dels, invs, { itemId: input.itemId, qty, unitPrice }, withBasis(pol, o), names);
      return { alerts: result.alerts, reasonRequired: result.reasonRequired, after: summarize(result.after) };
    },

    async recordDelivery(input: {
      orderId: string; itemId: string; deliveryDate: string; qty: string | number; unitPrice: string | number;
      permitNo?: string; reason?: string;
    }) {
      const check = await this.checkDelivery(input.orderId, input);
      const [row] = await db.insert(deliveries).values({
        orderId: input.orderId, itemId: input.itemId, deliveryDate: input.deliveryDate,
        qty: parseQty(input.qty)!, unitPrice: parseMoney(input.unitPrice)!,
        permitNo: input.permitNo?.trim() || null, reason: input.reason?.trim() ?? '',
      }).returning();
      return { delivery: row, alerts: check.alerts };
    },

    async recordInvoiceLine(input: { orderId: string; itemId: string; qty: string | number; amount: string | number; invoiceRef?: string }) {
      const qty = parseQty(input.qty);
      const amount = parseMoney(input.amount);
      if (qty === null || amount === null) throw new AppError(422, 'قيمة غير صحيحة');
      const [row] = await db.insert(invoiceLines).values({ orderId: input.orderId, itemId: input.itemId, qty, amount, invoiceRef: input.invoiceRef ?? '' }).returning();
      return row;
    },
  };
}

export function summarize(s: OrderStatus) {
  return {
    orderedValue: s.orderedValue, deliveredValue: s.deliveredValue, invoicedValue: s.invoicedValue,
    unbilledValue: s.unbilledValue, remainingValue: s.remainingValue, unbilledBp: s.unbilledBp,
    deliveredBp: s.deliveredBp, complete: s.complete, alerts: s.alerts,
  };
}

export type Service = ReturnType<typeof createService>;
