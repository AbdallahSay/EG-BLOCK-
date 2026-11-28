import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { createDb } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { seedBase } from '../src/db/seed';
import { buildApp } from '../src/app';

const URL = process.env.TEST_DATABASE_URL ?? 'postgres://egblock:egblock@localhost:5432/egblock_test';

let app: ReturnType<typeof buildApp>;
let close: () => Promise<void>;
let itemA: string, itemB: string, customerId: string, projectId: string, orderId: string;

beforeAll(async () => {
  const admin = postgres(URL, { onnotice: () => {} });
  await admin.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await admin.end();
  await runMigrations(URL);
  await seedBase(URL);
  const { db, sql } = createDb(URL);
  app = buildApp(db);
  close = async () => { await app.close(); await sql.end(); };
  const lookups = (await app.inject({ url: '/api/lookups' })).json();
  itemA = lookups.items.find((i: { code: string }) => i.code === 'B-20-20-40').id;
  itemB = lookups.items.find((i: { code: string }) => i.code === 'S-6-12-25').id;
  customerId = (await app.inject({ method: 'POST', url: '/api/customers', payload: { name: 'عميل اختبار' } })).json().id;
  projectId = (await app.inject({ method: 'POST', url: '/api/projects', payload: { customerId, name: 'مشروع اختبار', location: 'مدينتي' } })).json().id;
});
afterAll(async () => close());

describe('supply order API', () => {
  it('creates an order with lines', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/supply-orders',
      payload: { orderDate: '2026-11-28', customerId, projectId, statement: 'اختبار', lines: [
        { itemId: itemA, qty: '100', unitPrice: '3000' },
        { itemId: itemB, qty: '50', unitPrice: '2000' },
      ] },
    });
    expect(res.statusCode).toBe(201);
    orderId = res.json().id;
    const detail = (await app.inject({ url: `/api/supply-orders/${orderId}` })).json();
    expect(detail.status.orderedValue).toBe(40_000_000);
    expect(detail.lines).toHaveLength(2);
  });

  it('rejects a duplicate item in one order', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/supply-orders/${orderId}/lines`, payload: { itemId: itemA, qty: '1', unitPrice: '1' } });
    expect(res.statusCode).toBe(422);
  });

  it('rejects a project that belongs to another customer', async () => {
    const other = (await app.inject({ method: 'POST', url: '/api/customers', payload: { name: 'عميل آخر' } })).json().id;
    const res = await app.inject({ method: 'POST', url: '/api/supply-orders', payload: { orderDate: '2026-11-28', customerId: other, projectId, lines: [] } });
    expect(res.statusCode).toBe(422);
  });

  it('saves an over-delivery with a warning and no mandatory reason', async () => {
    const payload = { orderId, itemId: itemB, deliveryDate: '2026-11-28', qty: '51', unitPrice: '2000', permitNo: 'P-1' };
    const res = await app.inject({ method: 'POST', url: '/api/deliveries', payload });
    expect(res.statusCode).toBe(201);
    expect(res.json().alerts[0].code).toBe('OVER_DELIVERY');
  });

  it('rejects a repeated paper permit number', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/deliveries', payload: { orderId, itemId: itemA, deliveryDate: '2026-11-28', qty: '1', unitPrice: '3000', permitNo: 'P-1' } });
    expect(res.statusCode).toBe(409);
  });

  it('warns on price difference and keeps the order price editable', async () => {
    const check = (await app.inject({ method: 'POST', url: `/api/supply-orders/${orderId}/check-delivery`, payload: { itemId: itemA, qty: '1', unitPrice: '3100' } })).json();
    expect(check.alerts.map((a: { code: string }) => a.code)).toContain('PRICE_DIFF');
    expect(check.reasonRequired).toBe(false);
    const detail = (await app.inject({ url: `/api/supply-orders/${orderId}` })).json();
    const lineB = detail.lines.find((l: { itemId: string }) => l.itemId === itemB);
    expect(lineB.deliveryCount).toBe(1);
    const res = await app.inject({ method: 'PATCH', url: `/api/supply-orders/${orderId}/lines/${lineB.id}`, payload: { unitPrice: '2100' } });
    expect(res.statusCode).toBe(200);
    const after = (await app.inject({ url: `/api/supply-orders/${orderId}` })).json();
    expect(after.status.alerts.map((a: { code: string }) => a.code)).toContain('PRICE_DIFF');
    await app.inject({ method: 'PATCH', url: `/api/supply-orders/${orderId}/lines/${lineB.id}`, payload: { unitPrice: '2000' } });
    const qtyOk = await app.inject({ method: 'PATCH', url: `/api/supply-orders/${orderId}/lines/${lineB.id}`, payload: { qty: '60' } });
    expect(qtyOk.statusCode).toBe(200);
  });

  it('shows the 30% unbilled alert in the list and filters by it', async () => {
    // delivered 51 × 2,000 = 102,000 of 420,000 order value (after qty change) = 24.3% → no alert
    let list = (await app.inject({ url: '/api/supply-orders?filter=alert' })).json();
    expect(list.total).toBe(0); // 51 < 60 after the qty change, so no over-delivery either
    // add delivery to cross 30%: +10 thousand block × 3,000 = 30,000 → 132,000 / 420,000 = 31.4%
    await app.inject({ method: 'POST', url: '/api/deliveries', payload: { orderId, itemId: itemA, deliveryDate: '2026-11-28', qty: '10', unitPrice: '3000' } });
    list = (await app.inject({ url: '/api/supply-orders?filter=alert' })).json();
    const row = list.rows.find((r: { id: string }) => r.id === orderId);
    expect(row.summary.alerts.map((a: { code: string }) => a.code)).toContain('UNBILLED_THRESHOLD');
    const k = (await app.inject({ url: '/api/supply-orders/kpis' })).json();
    expect(k.openOrders).toBe(1);
    expect(k.unbilledOrders).toBe(1);
    expect(k.deliveredValue).toBe(13_200_000);
    const search = (await app.inject({ url: `/api/supply-orders?q=${encodeURIComponent('مدينتي')}` })).json();
    expect(search.total).toBe(1);
  });

  it('computes values before VAT for an order priced including VAT', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/supply-orders',
      payload: { orderDate: '2026-11-28', customerId, projectId, pricesIncludeVat: true, lines: [{ itemId: itemA, qty: '100', unitPrice: '3420' }] },
    });
    const id = res.json().id;
    expect(res.json().vatBp).toBe(1400);
    await app.inject({ method: 'POST', url: '/api/deliveries', payload: { orderId: id, itemId: itemA, deliveryDate: '2026-11-28', qty: '30', unitPrice: '3420' } });
    const d = (await app.inject({ url: `/api/supply-orders/${id}` })).json();
    expect(d.status.orderedValue).toBe(30_000_000);
    expect(d.status.deliveredValue).toBe(9_000_000);
    expect(d.status.unbilledBp).toBe(3000);
    expect(d.status.alerts[0].code).toBe('UNBILLED_THRESHOLD');
    await app.inject({ method: 'PATCH', url: `/api/supply-orders/${id}`, payload: { pricesIncludeVat: false } });
    const d2 = (await app.inject({ url: `/api/supply-orders/${id}` })).json();
    expect(d2.status.orderedValue).toBe(34_200_000);
  });
});
