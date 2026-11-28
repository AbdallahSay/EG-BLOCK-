/**
 * Customer profile: the customer's details and contacts, and for every project its supply
 * orders, deliveries and invoices. All money values are before VAT, from the engine.
 */
import { asc, eq } from 'drizzle-orm';
import { rollupOrders, cleanName, normalizePhone } from '@egblock/engine';
import type { Db } from './db/client';
import { customers, projects, contacts } from './db/schema';
import { AppError, type Service } from './service';

export function createProfileService(db: Db, svc: Service) {
  async function profile(customerId: string) {
    const customer = await db.query.customers.findFirst({ where: eq(customers.id, customerId) });
    if (!customer) throw new AppError(404, 'العميل غير موجود');
    const [projectRows, contactRows, orders] = await Promise.all([
      db.select().from(projects).where(eq(projects.customerId, customerId)).orderBy(asc(projects.name)),
      db.select().from(contacts).where(eq(contacts.customerId, customerId)).orderBy(asc(contacts.createdAt)),
      svc.ordersForCustomer(customerId),
    ]);
    const totals = (list: typeof orders) => rollupOrders(list.map((o) => ({
      orderedValue: o.summary.orderedValue, deliveredValue: o.summary.deliveredValue, invoicedValue: o.summary.invoicedValue,
      unbilledValue: o.summary.unbilledValue, remainingValue: o.summary.remainingValue,
      alertCount: o.summary.alerts.length, closed: o.order.closed,
    })));
    const lastDelivery = (list: typeof orders) =>
      list.flatMap((o) => o.deliveries.map((d) => d.deliveryDate)).sort().at(-1) ?? null;

    const projectsOut = projectRows.map((p) => {
      const mine = orders.filter((o) => o.order.projectId === p.id);
      return {
        ...p,
        totals: totals(mine),
        deliveryCount: mine.reduce((n, o) => n + o.deliveries.length, 0),
        lastDelivery: lastDelivery(mine),
        alerts: mine.flatMap((o) => o.summary.alerts.map((a) => ({ ...a, orderSerial: o.order.serialNo }))),
      };
    });
    return {
      customer,
      totals: { ...totals(orders), projects: projectRows.length, activeProjects: projectRows.filter((p) => p.active).length },
      lastDelivery: lastDelivery(orders),
      projects: projectsOut,
      contacts: contactRows,
      orders,
    };
  }

  async function addContact(input: { customerId: string; projectId?: string | null; name?: string; role?: string; phone?: string; notes?: string }) {
    const c = await db.query.customers.findFirst({ where: eq(customers.id, input.customerId) });
    if (!c) throw new AppError(404, 'العميل غير موجود');
    if (input.projectId) {
      const p = await db.query.projects.findFirst({ where: eq(projects.id, input.projectId) });
      if (!p || p.customerId !== input.customerId) throw new AppError(422, 'المشروع لا يخص هذا العميل');
    }
    const name = cleanName(input.name ?? '');
    const phone = normalizePhone(input.phone ?? '') ?? '';
    if (!name && !phone) throw new AppError(422, 'اكتب الاسم أو رقم الموبايل');
    const [row] = await db.insert(contacts).values({
      customerId: input.customerId, projectId: input.projectId ?? null, name, role: cleanName(input.role ?? ''), phone, notes: input.notes?.trim() ?? '',
    }).returning();
    return row;
  }

  async function updateContact(id: string, patch: { name?: string; role?: string; phone?: string; notes?: string; projectId?: string | null }) {
    const set: Record<string, unknown> = {};
    if (patch.name !== undefined) set.name = cleanName(patch.name);
    if (patch.role !== undefined) set.role = cleanName(patch.role);
    if (patch.phone !== undefined) set.phone = normalizePhone(patch.phone) ?? '';
    if (patch.notes !== undefined) set.notes = patch.notes.trim();
    if (patch.projectId !== undefined) set.projectId = patch.projectId;
    const [row] = await db.update(contacts).set(set).where(eq(contacts.id, id)).returning();
    if (!row) throw new AppError(404, 'جهة الاتصال غير موجودة');
    return row;
  }

  async function deleteContact(id: string) {
    await db.delete(contacts).where(eq(contacts.id, id));
  }

  return { profile, addContact, updateContact, deleteContact };
}
