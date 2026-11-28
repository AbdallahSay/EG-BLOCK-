import Fastify from 'fastify';
import { z } from 'zod';
import type { Db } from './db/client';
import { createService, AppError } from './service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صحيح');
const decimal = z.union([z.string(), z.number()]);
const lineSchema = z.object({ itemId: z.string().uuid(), qty: decimal, unitPrice: decimal });

export function buildApp(db: Db, opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  const svc = createService(db);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ error: err.message, details: err.details });
    if (err instanceof z.ZodError) return reply.status(422).send({ error: err.issues[0]?.message ?? 'بيانات غير صحيحة', details: err.issues });
    const pg = err as { code?: string; cause?: { code?: string } };
    if (pg.code === '23505' || pg.cause?.code === '23505') return reply.status(409).send({ error: 'القيمة مسجلة من قبل (مكررة)' });
    app.log.error(err);
    return reply.status(500).send({ error: 'خطأ في الخادم' });
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/lookups', async () => svc.lookups());

  app.post('/api/customers', async (req) => {
    const b = z.object({ name: z.string() }).parse(req.body);
    return svc.createCustomer(b.name);
  });
  app.post('/api/projects', async (req) => {
    const b = z.object({ customerId: z.string().uuid(), name: z.string(), location: z.string().default('') }).parse(req.body);
    return svc.createProject(b.customerId, b.name, b.location);
  });
  app.patch('/api/projects/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ location: z.string() }).parse(req.body);
    return svc.updateProjectLocation(id, b.location);
  });
  app.get('/api/projects/:id/open-orders', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return svc.openOrdersForProject(id);
  });

  app.get('/api/supply-orders', async (req) => {
    const q = z.object({
      q: z.string().optional(),
      filter: z.enum(['open', 'closed', 'alert', 'all']).optional(),
      page: z.coerce.number().int().optional(),
      pageSize: z.coerce.number().int().optional(),
    }).parse(req.query);
    return svc.listOrders(q);
  });
  app.get('/api/supply-orders/kpis', async () => svc.kpis());
  app.get('/api/supply-orders/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return svc.getOrder(id);
  });
  app.post('/api/supply-orders', async (req, reply) => {
    const b = z.object({
      orderDate: isoDate, customerId: z.string().uuid(), projectId: z.string().uuid(),
      customerRef: z.string().optional(), statement: z.string().optional(), notes: z.string().optional(),
      lines: z.array(lineSchema).default([]),
      pricesIncludeVat: z.boolean().optional(), vatBp: z.number().int().min(0).max(10000).optional(),
    }).parse(req.body);
    reply.status(201);
    return svc.createOrder(b);
  });
  app.patch('/api/supply-orders/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({
      orderDate: isoDate.optional(), customerRef: z.string().optional(), statement: z.string().optional(),
      notes: z.string().optional(), closed: z.boolean().optional(),
      pricesIncludeVat: z.boolean().optional(), vatBp: z.number().int().min(0).max(10000).optional(),
    }).parse(req.body);
    return svc.updateOrder(id, b);
  });
  app.post('/api/supply-orders/:id/lines', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    reply.status(201);
    return svc.addLine(id, lineSchema.parse(req.body));
  });
  app.patch('/api/supply-orders/:id/lines/:lineId', async (req) => {
    const p = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(req.params);
    return svc.updateLine(p.id, p.lineId, lineSchema.partial().parse(req.body));
  });
  app.delete('/api/supply-orders/:id/lines/:lineId', async (req, reply) => {
    const p = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(req.params);
    await svc.deleteLine(p.id, p.lineId);
    reply.status(204);
  });
  app.post('/api/supply-orders/:id/check-delivery', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ itemId: z.string().uuid(), qty: decimal, unitPrice: decimal }).parse(req.body);
    return svc.checkDelivery(id, b);
  });
  app.post('/api/deliveries', async (req, reply) => {
    const b = z.object({
      orderId: z.string().uuid(), itemId: z.string().uuid(), deliveryDate: isoDate,
      qty: decimal, unitPrice: decimal, permitNo: z.string().optional(), reason: z.string().optional(),
    }).parse(req.body);
    reply.status(201);
    return svc.recordDelivery(b);
  });
  app.post('/api/invoice-lines', async (req, reply) => {
    const b = z.object({
      orderId: z.string().uuid(), itemId: z.string().uuid(), qty: decimal, amount: decimal, invoiceRef: z.string().optional(),
    }).parse(req.body);
    reply.status(201);
    return svc.recordInvoiceLine(b);
  });

  return app;
}
