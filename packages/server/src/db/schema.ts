import {
  pgTable, uuid, text, integer, bigint, date, boolean, timestamp, serial, uniqueIndex, index, pgEnum,
} from 'drizzle-orm/pg-core';

/**
 * Units:
 *  - qty columns: thousandths of the item's pricing unit (thousand pieces or m²).
 *  - money columns: piasters.
 */

export const priceUnit = pgEnum('price_unit', ['thousand_pieces', 'm2', 'm3', 'ton', 'piece', 'trip']);

/**
 * name_key columns hold the unified form of the name (engine nameKey): two names with the same
 * key are the same code, so "بنك اهلى" and "بنك اهلى " cannot both exist.
 */
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  phone1: text('phone1'),
  phone2: text('phone2'),
  /** المسئول — the salesperson following the customer. */
  rep: text('rep').notNull().default(''),
  notes: text('notes').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('customers_name_key_uq').on(t.nameKey)]);

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  name: text('name').notNull(),
  /** المكان / الوجهة */
  location: text('location').notNull().default(''),
  notes: text('notes').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('projects_customer_name_uq').on(t.customerId, t.name)]);

export const items = pgTable('items', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  /** مجموعة الأصناف (مصمت، بلوك، انترلوك، اسمنت، ...). */
  groupName: text('group_name').notNull().default(''),
  priceUnit: priceUnit('price_unit').notNull(),
  piecesPerPallet: integer('pieces_per_pallet'),
  notes: text('notes').notNull().default(''),
  active: boolean('active').notNull().default(true),
}, (t) => [uniqueIndex('items_code_uq').on(t.code), uniqueIndex('items_name_key_uq').on(t.nameKey)]);

export const supplyOrders = pgTable('supply_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Internal sequential number shown to users. */
  serialNo: serial('serial_no').notNull(),
  orderDate: date('order_date').notNull(),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  /** Customer's own PO / contract number, if any. */
  customerRef: text('customer_ref').notNull().default(''),
  /** البيان — appears in the customer statement. */
  statement: text('statement').notNull().default(''),
  notes: text('notes').notNull().default(''),
  closed: boolean('closed').notNull().default(false),
  /** Unit prices on this order include VAT; values are converted to before-VAT for all calculations. */
  pricesIncludeVat: boolean('prices_include_vat').notNull().default(false),
  /** VAT rate in basis points (14% = 1400) used when pricesIncludeVat is true. */
  vatBp: integer('vat_bp').notNull().default(1400),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('supply_orders_serial_uq').on(t.serialNo),
  index('supply_orders_customer_idx').on(t.customerId),
  index('supply_orders_project_idx').on(t.projectId),
  index('supply_orders_date_idx').on(t.orderDate),
]);

export const supplyOrderLines = pgTable('supply_order_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => supplyOrders.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').notNull().references(() => items.id),
  qty: bigint('qty', { mode: 'number' }).notNull(),
  unitPrice: bigint('unit_price', { mode: 'number' }).notNull(),
  position: integer('position').notNull().default(0),
}, (t) => [uniqueIndex('supply_order_lines_item_uq').on(t.orderId, t.itemId)]);

/**
 * Goods delivered against an order. The sales daybook writes here; this module
 * reads it to compute remaining quantities.
 */
export const deliveries = pgTable('deliveries', {
  id: uuid('id').primaryKey().defaultRandom(),
  serialNo: serial('serial_no').notNull(),
  orderId: uuid('order_id').notNull().references(() => supplyOrders.id),
  itemId: uuid('item_id').notNull().references(() => items.id),
  deliveryDate: date('delivery_date').notNull(),
  qty: bigint('qty', { mode: 'number' }).notNull(),
  unitPrice: bigint('unit_price', { mode: 'number' }).notNull(),
  /** Paper permit number, typed manually, unique. */
  permitNo: text('permit_no'),
  /** Reason for over-delivery / item outside the order / price difference. */
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('deliveries_order_idx').on(t.orderId),
  uniqueIndex('deliveries_permit_uq').on(t.permitNo),
]);

/**
 * Invoiced quantities per order and item (pre-tax amount). Filled by the
 * invoice request module once the external accountant's invoice is uploaded.
 */
export const invoiceLines = pgTable('invoice_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => supplyOrders.id),
  itemId: uuid('item_id').notNull().references(() => items.id),
  qty: bigint('qty', { mode: 'number' }).notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  invoiceRef: text('invoice_ref').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('invoice_lines_order_idx').on(t.orderId)]);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** Kinds of simple codes kept in the codes sheet, besides customers and items. */
export const codeKind = pgEnum('code_kind', ['supplier', 'cash', 'account', 'rep', 'place', 'driver']);

/**
 * The rest of the codes sheet: suppliers, cash boxes and banks, accounts (expenses, advances,
 * custody), salespeople, places and drivers.
 */
export const codes = pgTable('codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: codeKind('kind').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  /** Supplier category, cash type (خزينة / بنك) or account direction (مصروفات / سلف / عهد). */
  groupName: text('group_name').notNull().default(''),
  phone1: text('phone1'),
  phone2: text('phone2'),
  notes: text('notes').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('codes_kind_name_key_uq').on(t.kind, t.nameKey), index('codes_kind_idx').on(t.kind)]);

/**
 * Old spellings kept after merging two codes, so the merged-away name still finds the
 * remaining code (when typing or importing).
 */
export const nameAliases = pgTable('name_aliases', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** customer | item | one of code_kind */
  kind: text('kind').notNull(),
  aliasKey: text('alias_key').notNull(),
  alias: text('alias').notNull(),
  targetId: uuid('target_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('name_aliases_kind_key_uq').on(t.kind, t.aliasKey)]);

/** Contact people and numbers for a customer, optionally for one of its projects. */
export const contacts = pgTable('contacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  projectId: uuid('project_id').references(() => projects.id),
  name: text('name').notNull().default(''),
  /** الصفة: مهندس الموقع، المحاسب، المالك ... */
  role: text('role').notNull().default(''),
  phone: text('phone').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('contacts_customer_idx').on(t.customerId), index('contacts_project_idx').on(t.projectId)]);
