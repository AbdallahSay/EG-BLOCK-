import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { createDb } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { seedBase } from '../src/db/seed';
import { buildApp } from '../src/app';

const URL = process.env.TEST_DATABASE_URL ?? 'postgres://egblock:egblock@localhost:5432/egblock_test';

let app: ReturnType<typeof buildApp>;
let close: () => Promise<void>;

beforeAll(async () => {
  const admin = postgres(URL, { onnotice: () => {} });
  await admin.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await admin.end();
  await runMigrations(URL);
  await seedBase(URL);
  const { db, sql } = createDb(URL);
  app = buildApp(db);
  close = async () => { await app.close(); await sql.end(); };
});
afterAll(async () => close());

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
const patch = (url: string, payload: object) => app.inject({ method: 'PATCH', url, payload });
const get = (url: string) => app.inject({ url }).then((r) => r.json());

describe('codes sheet', () => {
  it('seeds the cash boxes once each, without the duplicated spellings', async () => {
    const { rows, groups } = await get('/api/codes/cash');
    expect(rows.map((r: { name: string }) => r.name)).toContain('بنك اهلى');
    expect(rows).toHaveLength(8);
    expect(groups).toEqual([]);
  });

  it('refuses a name that exists with an extra space', async () => {
    const res = await post('/api/codes/cash', { name: 'بنك اهلى ', groupName: 'بنك' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('بنك اهلى');
  });

  it('refuses a customer written with another letter form', async () => {
    expect((await post('/api/codes/customer', { name: 'شركة القاهرة' })).statusCode).toBe(201);
    const res = await post('/api/codes/customer', { name: 'شركه القاهره ' });
    expect(res.statusCode).toBe(409);
  });

  it('stores phones with the leading zero', async () => {
    const res = await post('/api/codes/customer', { name: 'عميل موبايل', phone1: 1119992499, rep: 'عبد الحميد' });
    expect(res.json()).toMatchObject({ phone1: '01119992499', rep: 'عبد الحميد' });
    expect((await post('/api/codes/customer', { name: 'عميل رقم ناقص', phone1: '0111999249' })).statusCode).toBe(422);
    // Landlines are kept as typed.
    expect((await post('/api/codes/customer', { name: 'عميل تليفون أرضي', phone1: '0223456789' })).json().phone1).toBe('0223456789');
  });

  it('adds an item with unit and an automatic code', async () => {
    const res = await post('/api/codes/item', { name: 'اكسيد احمر', groupName: 'اكسيد', priceUnit: 'ton' });
    expect(res.statusCode).toBe(201);
    expect(res.json().code).toMatch(/^I-\d{3}$/);
    expect((await post('/api/codes/item', { name: 'صنف بلا وحدة' })).statusCode).toBe(422);
    expect((await post('/api/codes/item', { name: ' مصمت 6*12*25', priceUnit: 'thousand_pieces' })).statusCode).toBe(409);
  });

  it('only allows the account directions from the Excel file', async () => {
    expect((await post('/api/codes/account', { name: 'م.كهرباء', groupName: 'مصروفات' })).statusCode).toBe(201);
    expect((await post('/api/codes/account', { name: 'حساب', groupName: 'ايرادات' })).statusCode).toBe(422);
  });

  it('shows names that differ only by a space as similar', async () => {
    await post('/api/codes/rep', { name: 'عبد الحميد' });
    await post('/api/codes/rep', { name: 'عبدالحميد' });
    const { groups } = await get('/api/codes/rep');
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('similar');
    const { summary } = await get('/api/codes');
    expect(summary.rep).toMatchObject({ total: 2, similarGroups: 1 });
  });

  it('merges two customers: projects, orders and the old name move to the kept one', async () => {
    const keep = (await post('/api/codes/customer', { name: 'شركة النور للمقاولات' })).json();
    const old = (await post('/api/codes/customer', { name: 'النور للمقاولات', phone1: '01001019912' })).json();
    const items = (await get('/api/lookups')).items;
    const itemId = items.find((i: { code: string }) => i.code === 'B-20-20-40').id;
    const pKeep = (await post('/api/projects', { customerId: keep.id, name: 'مشروع المدرسة' })).json();
    const pOld = (await post('/api/projects', { customerId: old.id, name: 'مشروع المدرسه', location: 'العبور' })).json();
    const pOther = (await post('/api/projects', { customerId: old.id, name: 'مشروع المول' })).json();
    const order = (await post('/api/supply-orders', { orderDate: '2026-11-20', customerId: old.id, projectId: pOld.id, lines: [{ itemId, qty: '10', unitPrice: '20000' }] })).json();

    const res = await post('/api/codes/customer/merge', { fromId: old.id, intoId: keep.id });
    expect(res.statusCode).toBe(200);

    const prof = await get(`/api/customers/${keep.id}/profile`);
    expect(prof.customer.phone1).toBe('01001019912');
    expect(prof.projects.map((p: { name: string }) => p.name).sort()).toEqual(['مشروع المدرسة', 'مشروع المول']);
    const school = prof.projects.find((p: { id: string }) => p.id === pKeep.id);
    expect(school.location).toBe('العبور');
    expect(school.totals.orders).toBe(1);
    expect(prof.orders[0].order.id).toBe(order.id);
    expect(prof.projects.some((p: { id: string }) => p.id === pOther.id)).toBe(true);

    // The old spelling now leads to the kept customer.
    const again = (await post('/api/customers', { name: 'النور للمقاولات' })).json();
    expect(again.id).toBe(keep.id);
    expect((await post('/api/codes/customer', { name: 'النور للمقاولات' })).statusCode).toBe(409);
  });

  it('does not change the unit of an item used in an order', async () => {
    const items = (await get('/api/lookups')).items;
    const id = items.find((i: { code: string }) => i.code === 'B-20-20-40').id;
    expect((await patch(`/api/codes/item/${id}`, { priceUnit: 'm2' })).statusCode).toBe(409);
    expect((await patch(`/api/codes/item/${id}`, { piecesPerPallet: '105' })).statusCode).toBe(200);
  });
});

describe('customer profile', () => {
  it('rolls up orders per project and keeps contacts', async () => {
    const c = (await post('/api/codes/customer', { name: 'عميل البروفايل' })).json();
    const items = (await get('/api/lookups')).items;
    const itemId = items.find((i: { code: string }) => i.code === 'S-6-12-25').id;
    const p1 = (await post('/api/projects', { customerId: c.id, name: 'فيلا 1', location: 'مدينتي' })).json();
    const p2 = (await post('/api/projects', { customerId: c.id, name: 'فيلا 2', location: 'التجمع' })).json();
    const o1 = (await post('/api/supply-orders', { orderDate: '2026-11-01', customerId: c.id, projectId: p1.id, lines: [{ itemId, qty: '100', unitPrice: '2800' }] })).json();
    await post('/api/supply-orders', { orderDate: '2026-11-02', customerId: c.id, projectId: p2.id, lines: [{ itemId, qty: '50', unitPrice: '2800' }] });
    await post('/api/deliveries', { orderId: o1.id, itemId, deliveryDate: '2026-11-05', qty: '40', unitPrice: '2800', permitNo: 'P-PROFILE-1' });
    await post('/api/invoice-lines', { orderId: o1.id, itemId, qty: '20', amount: '56000', invoiceRef: 'F-1' });

    const contact = await post(`/api/customers/${c.id}/contacts`, { projectId: p1.id, name: 'م / أحمد', role: 'مهندس الموقع', phone: '1001019912' });
    expect(contact.statusCode).toBe(201);
    expect(contact.json().phone).toBe('01001019912');
    expect((await post(`/api/customers/${c.id}/contacts`, { projectId: p1.id })).statusCode).toBe(422);

    const prof = await get(`/api/customers/${c.id}/profile`);
    expect(prof.totals).toMatchObject({ projects: 2, orders: 2, openOrders: 2, orderedValue: 420_000_00, deliveredValue: 112_000_00, invoicedValue: 56_000_00, unbilledValue: 56_000_00 });
    const v1 = prof.projects.find((p: { id: string }) => p.id === p1.id);
    expect(v1.totals).toMatchObject({ orders: 1, orderedValue: 280_000_00, remainingValue: 168_000_00 });
    expect(v1.deliveryCount).toBe(1);
    expect(v1.lastDelivery).toBe('2026-11-05');
    expect(prof.contacts).toHaveLength(1);
    expect(prof.orders.find((o: { order: { id: string } }) => o.order.id === o1.id).invoices[0].invoiceRef).toBe('F-1');
  });

  it('renames a project but not to the name of a sibling', async () => {
    const c = (await post('/api/codes/customer', { name: 'عميل المشاريع' })).json();
    const a = (await post('/api/projects', { customerId: c.id, name: 'أ' })).json();
    await post('/api/projects', { customerId: c.id, name: 'ب' });
    expect((await patch(`/api/projects/${a.id}`, { name: 'ب ' })).statusCode).toBe(409);
    expect((await patch(`/api/projects/${a.id}`, { name: 'ج', notes: 'ملاحظة' })).json()).toMatchObject({ name: 'ج', notes: 'ملاحظة' });
  });
});
