/**
 * Supply order rules (approved decisions):
 *  1. Every customer/project delivery is linked to a supply order.
 *  2. Remaining quantity is tracked per item.
 *  3. Alert when the delivered-but-not-invoiced value reaches 30% of the order value.
 *  4. Each delivery is compared with the order price; any difference raises an alert.
 *     The order price itself stays editable.
 *  5. Delivering more than ordered, or an item outside the order, raises an alert.
 *  6. Prices may be entered including or excluding VAT (per order). All values,
 *     including the unbilled ratio, are computed before VAT; invoiced amounts are
 *     always recorded before VAT.
 *  All alerts are warnings only: nothing is blocked and no reason is mandatory
 *  (a reason can still be recorded).
 *
 * All amounts are integers (see money.ts). The functions here are pure.
 */
import { lineValue, netOfVat, ratioBp, sum, formatQty, formatMoney, formatBp, type Piasters, type QtyMilli } from './money';

export interface OrderLineInput {
  itemId: string;
  qty: QtyMilli;
  unitPrice: Piasters;
}

export interface DeliveryInput {
  id?: string;
  itemId: string;
  qty: QtyMilli;
  unitPrice: Piasters;
}

export interface InvoiceInput {
  itemId: string;
  qty: QtyMilli;
  /** Invoiced amount before tax. */
  amount: Piasters;
}

export interface SupplyOrderPolicy {
  /** Unbilled-value alert threshold in basis points of order value (3000 = 30%). */
  unbilledAlertBp: number;
  /** True when the order's unit prices include VAT. */
  pricesIncludeVat?: boolean;
  /** VAT rate in basis points used to remove VAT when pricesIncludeVat is true. */
  vatBp?: number;
}

export const DEFAULT_POLICY: SupplyOrderPolicy = { unbilledAlertBp: 3000 };

export type AlertCode =
  | 'UNBILLED_THRESHOLD'
  | 'OVER_DELIVERY'
  | 'PRICE_DIFF'
  | 'ITEM_NOT_IN_ORDER'
  | 'OVER_INVOICED';

export interface Alert {
  code: AlertCode;
  itemId?: string;
  message: string;
  /** Reserved: all current rules are warnings only, so this is always false. */
  reasonRequired: boolean;
}

export interface LineStatus {
  itemId: string;
  inOrder: boolean;
  orderedQty: QtyMilli;
  unitPrice: Piasters;
  orderedValue: Piasters;
  deliveredQty: QtyMilli;
  deliveredValue: Piasters;
  remainingQty: QtyMilli;
  remainingValue: Piasters;
  overQty: QtyMilli;
  invoicedQty: QtyMilli;
  invoicedValue: Piasters;
  unbilledValue: Piasters;
  priceDiffCount: number;
  deliveredBp: number;
}

export interface OrderStatus {
  lines: LineStatus[];
  orderedValue: Piasters;
  deliveredValue: Piasters;
  invoicedValue: Piasters;
  unbilledValue: Piasters;
  remainingValue: Piasters;
  /** Unbilled value as a share of order value, basis points. */
  unbilledBp: number;
  deliveredBp: number;
  complete: boolean;
  alerts: Alert[];
}

export interface OrderValidationError {
  index: number;
  field: 'itemId' | 'qty' | 'unitPrice';
  message: string;
}

export function validateOrderLines(lines: readonly OrderLineInput[]): OrderValidationError[] {
  const errors: OrderValidationError[] = [];
  const seen = new Set<string>();
  lines.forEach((l, index) => {
    if (!l.itemId) errors.push({ index, field: 'itemId', message: 'اختر الصنف' });
    else if (seen.has(l.itemId)) errors.push({ index, field: 'itemId', message: 'الصنف مكرر في نفس الأمر' });
    else seen.add(l.itemId);
    if (!Number.isSafeInteger(l.qty) || l.qty <= 0) errors.push({ index, field: 'qty', message: 'الكمية يجب أن تكون أكبر من صفر' });
    if (!Number.isSafeInteger(l.unitPrice) || l.unitPrice <= 0)
      errors.push({ index, field: 'unitPrice', message: 'سعر الوحدة يجب أن يكون أكبر من صفر' });
  });
  return errors;
}

function groupBy<T extends { itemId: string }>(rows: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const list = m.get(r.itemId);
    if (list) list.push(r);
    else m.set(r.itemId, [r]);
  }
  return m;
}

export function computeOrderStatus(
  lines: readonly OrderLineInput[],
  deliveries: readonly DeliveryInput[],
  invoices: readonly InvoiceInput[],
  policy: SupplyOrderPolicy = DEFAULT_POLICY,
  itemName: (itemId: string) => string = (id) => id,
): OrderStatus {
  const toNet = (gross: number) => (policy.pricesIncludeVat ? netOfVat(gross, policy.vatBp ?? 0) : gross);
  const value = (qty: number, price: number) => toNet(lineValue(qty, price));
  const dByItem = groupBy(deliveries);
  const iByItem = groupBy(invoices);
  const alerts: Alert[] = [];

  const itemIds = [...lines.map((l) => l.itemId)];
  for (const id of [...dByItem.keys(), ...iByItem.keys()]) if (!itemIds.includes(id)) itemIds.push(id);

  const statuses: LineStatus[] = itemIds.map((itemId) => {
    const line = lines.find((l) => l.itemId === itemId);
    const ds = dByItem.get(itemId) ?? [];
    const is = iByItem.get(itemId) ?? [];
    const orderedQty = line?.qty ?? 0;
    const unitPrice = line?.unitPrice ?? 0;
    const deliveredQty = sum(ds.map((d) => d.qty));
    const deliveredValue = sum(ds.map((d) => value(d.qty, d.unitPrice)));
    const invoicedQty = sum(is.map((i) => i.qty));
    const invoicedValue = sum(is.map((i) => i.amount));
    const remainingQty = Math.max(orderedQty - deliveredQty, 0);
    const overQty = Math.max(deliveredQty - orderedQty, 0);
    const priceDiffCount = line ? ds.filter((d) => d.unitPrice !== line.unitPrice).length : 0;
    const name = itemName(itemId);

    if (!line && ds.length > 0) {
      alerts.push({
        code: 'ITEM_NOT_IN_ORDER', itemId, reasonRequired: false,
        message: `تم توريد ${name} وهو غير موجود في أمر التوريد`,
      });
    } else if (overQty > 0) {
      alerts.push({
        code: 'OVER_DELIVERY', itemId, reasonRequired: false,
        message: `توريد زائد في ${name}: ${formatQty(overQty)} فوق الكمية المطلوبة`,
      });
    }
    if (priceDiffCount > 0) {
      alerts.push({
        code: 'PRICE_DIFF', itemId, reasonRequired: false,
        message: `${priceDiffCount} حركة في ${name} بسعر مختلف عن سعر الأمر ${formatMoney(unitPrice)}`,
      });
    }
    if (invoicedQty > deliveredQty) {
      alerts.push({
        code: 'OVER_INVOICED', itemId, reasonRequired: false,
        message: `المفوتر في ${name} أكبر من المورد`,
      });
    }

    const orderedValue = value(orderedQty, unitPrice);
    return {
      itemId, inOrder: !!line, orderedQty, unitPrice, orderedValue,
      deliveredQty, deliveredValue, remainingQty,
      remainingValue: value(remainingQty, unitPrice),
      overQty, invoicedQty, invoicedValue,
      unbilledValue: deliveredValue - invoicedValue,
      priceDiffCount,
      deliveredBp: ratioBp(deliveredQty, orderedQty),
    };
  });

  const orderedValue = sum(statuses.map((s) => s.orderedValue));
  const deliveredValue = sum(statuses.map((s) => s.deliveredValue));
  const invoicedValue = sum(statuses.map((s) => s.invoicedValue));
  const unbilledValue = Math.max(deliveredValue - invoicedValue, 0);
  const unbilledBp = ratioBp(unbilledValue, orderedValue);

  // Exact comparison (no rounding): unbilled / ordered >= threshold.
  if (orderedValue > 0 && BigInt(unbilledValue) * 10000n >= BigInt(policy.unbilledAlertBp) * BigInt(orderedValue)) {
    alerts.unshift({
      code: 'UNBILLED_THRESHOLD', reasonRequired: false,
      message: `غير المفوتر ${formatMoney(unbilledValue)} = ${formatBp(unbilledBp)} من قيمة الأمر (الحد ${formatBp(policy.unbilledAlertBp)})`,
    });
  }

  return {
    lines: statuses,
    orderedValue, deliveredValue, invoicedValue, unbilledValue,
    remainingValue: sum(statuses.map((s) => s.remainingValue)),
    unbilledBp,
    deliveredBp: ratioBp(deliveredValue, orderedValue),
    complete: lines.length > 0 && statuses.every((s) => !s.inOrder || s.remainingQty === 0),
    alerts,
  };
}

export interface DeliveryCheck {
  /** Alerts that the proposed delivery itself triggers (new or worsened). */
  alerts: Alert[];
  reasonRequired: boolean;
  /** Order status if the delivery is saved. */
  after: OrderStatus;
}

/**
 * Checks a proposed delivery against the order before it is saved.
 * Nothing is blocked: the caller shows the warnings; a reason is optional.
 */
export function checkDelivery(
  lines: readonly OrderLineInput[],
  deliveries: readonly DeliveryInput[],
  invoices: readonly InvoiceInput[],
  proposed: DeliveryInput,
  policy: SupplyOrderPolicy = DEFAULT_POLICY,
  itemName: (itemId: string) => string = (id) => id,
): DeliveryCheck {
  const before = computeOrderStatus(lines, deliveries, invoices, policy, itemName);
  const after = computeOrderStatus(lines, [...deliveries, proposed], invoices, policy, itemName);
  const line = lines.find((l) => l.itemId === proposed.itemId);
  const name = itemName(proposed.itemId);
  const alerts: Alert[] = [];

  if (!line) {
    alerts.push({
      code: 'ITEM_NOT_IN_ORDER', itemId: proposed.itemId, reasonRequired: false,
      message: `${name} غير موجود في أمر التوريد`,
    });
  } else {
    const prev = before.lines.find((s) => s.itemId === proposed.itemId)!;
    const next = after.lines.find((s) => s.itemId === proposed.itemId)!;
    if (next.overQty > prev.overQty) {
      alerts.push({
        code: 'OVER_DELIVERY', itemId: proposed.itemId, reasonRequired: false,
        message: `توريد زائد: المتبقي ${formatQty(prev.remainingQty)} والمطلوب توريده ${formatQty(proposed.qty)}`,
      });
    }
    if (proposed.unitPrice !== line.unitPrice) {
      alerts.push({
        code: 'PRICE_DIFF', itemId: proposed.itemId, reasonRequired: false,
        message: `السعر ${formatMoney(proposed.unitPrice)} مختلف عن سعر الأمر ${formatMoney(line.unitPrice)}`,
      });
    }
  }
  const crossed = after.alerts.find((a) => a.code === 'UNBILLED_THRESHOLD');
  if (crossed) alerts.push(crossed);

  return { alerts, reasonRequired: alerts.some((a) => a.reasonRequired), after };
}

