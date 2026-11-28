import type { Piasters } from './money';
import { ratioBp } from './money';

export interface OrderTotals {
  orderedValue: Piasters; deliveredValue: Piasters; invoicedValue: Piasters;
  unbilledValue: Piasters; remainingValue: Piasters; alertCount: number; closed: boolean;
}

export interface Rollup {
  orders: number; openOrders: number; alertOrders: number;
  orderedValue: Piasters; deliveredValue: Piasters; invoicedValue: Piasters;
  unbilledValue: Piasters; remainingValue: Piasters;
  /** Share of delivered value not invoiced yet, in basis points. */
  unbilledBp: number;
  deliveredBp: number;
}

/** Adds up supply orders for a project or a whole customer (all values before VAT). */
export function rollupOrders(orders: readonly OrderTotals[]): Rollup {
  const r = { orders: orders.length, openOrders: 0, alertOrders: 0, orderedValue: 0, deliveredValue: 0, invoicedValue: 0, unbilledValue: 0, remainingValue: 0 };
  for (const o of orders) {
    if (!o.closed) r.openOrders += 1;
    if (o.alertCount > 0) r.alertOrders += 1;
    r.orderedValue += o.orderedValue;
    r.deliveredValue += o.deliveredValue;
    r.invoicedValue += o.invoicedValue;
    r.unbilledValue += o.unbilledValue;
    // Remaining only counts orders still open.
    if (!o.closed) r.remainingValue += o.remainingValue;
  }
  return { ...r, unbilledBp: ratioBp(r.unbilledValue, r.deliveredValue), deliveredBp: ratioBp(r.deliveredValue, r.orderedValue) };
}
