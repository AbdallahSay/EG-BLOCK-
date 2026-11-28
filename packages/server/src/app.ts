import Fastify from 'fastify';
import { z } from 'zod';
import type { Db } from './db/client';
import { createService, AppError } from './service';
import { createCodesService, CODE_KINDS, KIND_LABELS, GROUP_CHOICES } from './codes';
import { createProfileService } from './profile';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صحيح');
const decimal = z.union([z.string(), z.number()]);
const lineSchema = z.object({ itemId: z.string().uuid(), qty: decimal, unitPrice: decimal });

export function buildApp(db: Db, opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  const svc = createService(db);
  const codesSvc = createCodesService(db);
  const profileSvc = createProfileService(db, svc);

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
    const b = z.object({ customerId: z.string().uuid(), name: z.string(), location: z.string().default(''), notes: z.string().default('') }).parse(req.body);
    return svc.createProject(b.customerId, b.name, b.location, b.notes);
  });
  app.patch('/api/projects/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ name: z.string().optional(), location: z.string().optional(), notes: z.string().optional(), active: z.boolean().optional() }).parse(req.body);
    return svc.updateProject(id, b);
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

  // ---------- codes sheet ----------
  const kindParam = z.object({ kind: z.enum(CODE_KINDS) });
  const codeBody = z.object({
    name: z.string().optional(), code: z.string().optional(), groupName: z.string().optional(),
    phone1: z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v === undefined || v === null ? v : String(v))),
    phone2: z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v === undefined || v === null ? v : String(v))),
    rep: z.string().optional(), notes: z.string().optional(), active: z.boolean().optional(),
    priceUnit: z.string().optional(), piecesPerPallet: z.union([z.string(), z.number()]).nullable().optional(),
  });
  app.get('/api/codes', async () => ({ kinds: CODE_KINDS.map((k) => ({ kind: k, label: KIND_LABELS[k] })), groupChoices: GROUP_CHOICES, summary: await codesSvc.summary() }));
  app.get('/api/codes/:kind', async (req) => codesSvc.list(kindParam.parse(req.params).kind));
  app.post('/api/codes/:kind', async (req, reply) => {
    const { kind } = kindParam.parse(req.params);
    reply.status(201);
    return codesSvc.create(kind, codeBody.parse(req.body));
  });
  app.patch('/api/codes/:kind/:id', async (req) => {
    const p = kindParam.extend({ id: z.string().uuid() }).parse(req.params);
    return codesSvc.update(p.kind, p.id, codeBody.parse(req.body));
  });
  app.post('/api/codes/:kind/merge', async (req) => {
    const { kind } = kindParam.parse(req.params);
    const b = z.object({ fromId: z.string().uuid(), intoId: z.string().uuid() }).parse(req.body);
    return codesSvc.merge(kind, b.fromId, b.intoId);
  });

  // ---------- customer profile ----------
  app.get('/api/customers/:id/profile', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return profileSvc.profile(id);
  });
  const contactBody = z.object({
    projectId: z.string().uuid().nullable().optional(), name: z.string().optional(), role: z.string().optional(),
    phone: z.union([z.string(), z.number()]).optional().transform((v) => (v === undefined ? v : String(v))), notes: z.string().optional(),
  });
  app.post('/api/customers/:id/contacts', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    reply.status(201);
    return profileSvc.addContact({ customerId: id, ...contactBody.parse(req.body) });
  });
  app.patch('/api/contacts/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return profileSvc.updateContact(id, contactBody.parse(req.body));
  });
  app.delete('/api/contacts/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await profileSvc.deleteContact(id);
    reply.status(204);
  });

  return app;
}
