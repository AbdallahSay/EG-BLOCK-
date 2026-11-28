import type { Alert } from '@egblock/engine';

export interface Customer { id: string; name: string }
export interface Project { id: string; customerId: string; name: string; location: string }
export interface Item { id: string; code: string; name: string; priceUnit: 'thousand_pieces' | 'm2'; piecesPerPallet: number | null }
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
