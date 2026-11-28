import type { Alert, PriceUnit, Rollup } from '@egblock/engine';

export interface Customer { id: string; name: string; phone1: string | null; phone2: string | null; rep: string; notes: string; active: boolean }
export interface Project { id: string; customerId: string; name: string; location: string; notes: string; active: boolean }
export interface Item { id: string; code: string; name: string; priceUnit: PriceUnit; groupName: string; piecesPerPallet: number | null }
export interface Lookups { customers: Customer[]; projects: Project[]; items: Item[]; policy: { unbilledAlertBp: number } }

export interface Summary {
  orderedValue: number; deliveredValue: number; invoicedValue: number; unbilledValue: number;
  remainingValue: number; unbilledBp: number; deliveredBp: number; complete: boolean; alerts: Alert[];
}
export interface OrderRow {
  id: string; serialNo: number; orderDate: string; customerId: string; customerName: string;
  projectId: string; projectName: string; location: string; customerRef: string; statement: string;
  notes: string; closed: boolean; pricesIncludeVat: boolean; vatBp: number; lineCount: number; summary: Summary;
}
export interface OrderLine { id: string; orderId: string; itemId: string; qty: number; unitPrice: number; deliveryCount: number }
export interface LineStatus {
  itemId: string; inOrder: boolean; orderedQty: number; unitPrice: number; orderedValue: number;
  deliveredQty: number; deliveredValue: number; remainingQty: number; remainingValue: number; overQty: number;
  invoicedQty: number; invoicedValue: number; unbilledValue: number; priceDiffCount: number; deliveredBp: number;
}
export interface Delivery { id: string; serialNo: number; itemId: string; deliveryDate: string; qty: number; unitPrice: number; permitNo: string | null; reason: string }
export interface OrderDetail {
  order: Omit<OrderRow, 'customerName' | 'projectName' | 'location' | 'lineCount' | 'summary'>;
  lines: OrderLine[]; deliveries: Delivery[];
  status: Summary & { lines: LineStatus[] };
}

export interface Kpis {
  openOrders: number; orderedValue: number; deliveredValue: number; remainingValue: number;
  unbilledValue: number; alertOrders: number; unbilledOrders: number; unbilledAlertBp: number;
}

export type CodeKind = 'customer' | 'item' | 'supplier' | 'cash' | 'account' | 'rep' | 'place' | 'driver';
export interface CodeRow {
  id: string; kind: CodeKind; code: string; name: string; groupName: string;
  phone1: string | null; phone2: string | null; rep: string; notes: string; active: boolean;
  priceUnit?: PriceUnit; piecesPerPallet?: number | null; uses: number;
}
export interface DupGroup { kind: 'same' | 'similar'; key: string; codes: CodeRow[] }
export interface KindSummary { total: number; active: number; duplicateGroups: number; similarGroups: number; missingPhone?: number }
export interface CodesMeta { kinds: { kind: CodeKind; label: string }[]; groupChoices: Partial<Record<CodeKind, string[]>>; summary: Record<CodeKind, KindSummary> }

export interface Contact { id: string; customerId: string; projectId: string | null; name: string; role: string; phone: string; notes: string }
export interface ProfileOrder {
  order: { id: string; serialNo: number; orderDate: string; projectId: string; customerRef: string; statement: string; notes: string; closed: boolean; pricesIncludeVat: boolean; vatBp: number };
  lineCount: number; summary: Summary;
  deliveries: { id: string; serialNo: number; itemId: string; deliveryDate: string; qty: number; unitPrice: number; permitNo: string | null }[];
  invoices: { id: string; itemId: string; qty: number; amount: number; invoiceRef: string; createdAt: string }[];
}
export interface ProfileProject extends Project {
  totals: Rollup; deliveryCount: number; lastDelivery: string | null; alerts: (Alert & { orderSerial: number })[];
}
export interface Profile {
  customer: Customer;
  totals: Rollup & { projects: number; activeProjects: number };
  lastDelivery: string | null;
  projects: ProfileProject[]; contacts: Contact[]; orders: ProfileOrder[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'خطأ', data.details);
  return data as T;
}

export const api = {
  lookups: () => req<Lookups>('GET', '/api/lookups'),
  createCustomer: (name: string) => req<Customer>('POST', '/api/customers', { name }),
  createProject: (customerId: string, name: string, location: string) =>
    req<Project>('POST', '/api/projects', { customerId, name, location }),
  updateProject: (id: string, location: string) => req<Project>('PATCH', `/api/projects/${id}`, { location }),
  patchProject: (id: string, b: Partial<Pick<Project, 'name' | 'location' | 'notes' | 'active'>>) => req<Project>('PATCH', `/api/projects/${id}`, b),
  createProjectFull: (customerId: string, name: string, location: string, notes: string) =>
    req<Project>('POST', '/api/projects', { customerId, name, location, notes }),
  codesMeta: () => req<CodesMeta>('GET', '/api/codes'),
  listCodes: (kind: CodeKind) => req<{ rows: CodeRow[]; groups: DupGroup[] }>('GET', `/api/codes/${kind}`),
  createCode: (kind: CodeKind, b: Record<string, unknown>) => req<{ id: string }>('POST', `/api/codes/${kind}`, b),
  updateCode: (kind: CodeKind, id: string, b: Record<string, unknown>) => req('PATCH', `/api/codes/${kind}/${id}`, b),
  mergeCodes: (kind: CodeKind, fromId: string, intoId: string) => req('POST', `/api/codes/${kind}/merge`, { fromId, intoId }),
  profile: (id: string) => req<Profile>('GET', `/api/customers/${id}/profile`),
  addContact: (customerId: string, b: Partial<Contact>) => req<Contact>('POST', `/api/customers/${customerId}/contacts`, b),
  updateContact: (id: string, b: Partial<Contact>) => req<Contact>('PATCH', `/api/contacts/${id}`, b),
  deleteContact: (id: string) => req('DELETE', `/api/contacts/${id}`),
  listOrders: (q: string, filter: string, page = 1) =>
    req<{ rows: OrderRow[]; total: number; page: number; pageSize: number }>(
      'GET', `/api/supply-orders?${new URLSearchParams({ q, filter, page: String(page), pageSize: '200' })}`),
  kpis: () => req<Kpis>('GET', '/api/supply-orders/kpis'),
  getOrder: (id: string) => req<OrderDetail>('GET', `/api/supply-orders/${id}`),
  createOrder: (b: { orderDate: string; customerId: string; projectId: string; customerRef: string; statement: string; notes: string; pricesIncludeVat: boolean }) =>
    req<{ id: string }>('POST', '/api/supply-orders', { ...b, lines: [] }),
  updateOrder: (id: string, b: Record<string, unknown>) => req('PATCH', `/api/supply-orders/${id}`, b),
  addLine: (id: string, b: { itemId: string; qty: string; unitPrice: string }) => req('POST', `/api/supply-orders/${id}/lines`, b),
  updateLine: (id: string, lineId: string, b: Record<string, string>) => req('PATCH', `/api/supply-orders/${id}/lines/${lineId}`, b),
  deleteLine: (id: string, lineId: string) => req('DELETE', `/api/supply-orders/${id}/lines/${lineId}`),
};
