/**
 * DEMO DATA ONLY — for trying the screen. Names, quantities and prices are
 * placeholders, not real factory data. Never run against the production database.
 */
import { createDb } from './client';
import { createService } from '../service';
import { items } from './schema';

const { db, sql } = createDb();
const svc = createService(db);
const all = await db.select().from(items);
const byCode = (c: string) => all.find((i) => i.code === c)!.id;

const c1 = await svc.createCustomer('عميل تجريبي أ');
const p1 = await svc.createProject(c1.id, 'مشروع تجريبي 1', 'مدينتي');
const c2 = await svc.createCustomer('عميل تجريبي ب');
const p2 = await svc.createProject(c2.id, 'مشروع تجريبي 2', 'مدينة النور');

const o1 = await svc.createOrder({
  orderDate: '2026-11-02', customerId: c1.id, projectId: p1.id, customerRef: 'PO-101',
  statement: 'توريد بلوك ومصمت — تجريبي', lines: [
    { itemId: byCode('B-20-20-40'), qty: '100', unitPrice: '3000' },
    { itemId: byCode('S-6-12-25'), qty: '50', unitPrice: '2000' },
  ],
});
for (const [d, q, p] of [['2026-11-10', '20', '3000'], ['2026-11-15', '25', '3000']] as const) {
  await svc.recordDelivery({ orderId: o1.id, itemId: byCode('B-20-20-40'), deliveryDate: d, qty: q, unitPrice: p });
}
await svc.recordDelivery({ orderId: o1.id, itemId: byCode('S-6-12-25'), deliveryDate: '2026-11-20', qty: '10', unitPrice: '2100' });

const o2 = await svc.createOrder({
  orderDate: '2026-11-05', customerId: c2.id, projectId: p2.id, statement: 'توريد مصمت — تجريبي',
  lines: [{ itemId: byCode('S-6-10-20'), qty: '30', unitPrice: '1800' }],
});
await svc.recordDelivery({ orderId: o2.id, itemId: byCode('S-6-10-20'), deliveryDate: '2026-11-12', qty: '31', unitPrice: '1800', reason: 'طلب العميل زيادة هالك — تجريبي' });
await svc.recordInvoiceLine({ orderId: o2.id, itemId: byCode('S-6-10-20'), qty: '31', amount: '55800' });

await sql.end();
console.log('demo data seeded');
