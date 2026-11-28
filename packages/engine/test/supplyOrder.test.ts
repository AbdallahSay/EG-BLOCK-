import { describe, it, expect } from 'vitest';
import { computeOrderStatus, checkDelivery, validateOrderLines, canChangeLinePrice, type OrderLineInput } from '../src';

// Quantities in thousandths of the pricing unit, prices in piasters.
const BLOCK = 'block-20';
const SOLID = 'solid-6x12';
const lines: OrderLineInput[] = [
  { itemId: BLOCK, qty: 100_000, unitPrice: 300_000 }, // 100 thousand × 3,000 = 300,000
  { itemId: SOLID, qty: 50_000, unitPrice: 200_000 }, //  50 thousand × 2,000 = 100,000
];
// Order value = 400,000 EGP; 30% = 120,000 EGP.

describe('computeOrderStatus', () => {
  it('reports ordered value and full remaining on a new order', () => {
    const s = computeOrderStatus(lines, [], []);
    expect(s.orderedValue).toBe(40_000_000);
    expect(s.remainingValue).toBe(40_000_000);
    expect(s.lines.map((l) => l.remainingQty)).toEqual([100_000, 50_000]);
    expect(s.alerts).toEqual([]);
    expect(s.complete).toBe(false);
  });

  it('tracks remaining per item', () => {
    const s = computeOrderStatus(lines, [
      { itemId: BLOCK, qty: 10_500, unitPrice: 300_000 },
      { itemId: BLOCK, qty: 9_500, unitPrice: 300_000 },
      { itemId: SOLID, qty: 50_000, unitPrice: 200_000 },
    ], []);
    const block = s.lines.find((l) => l.itemId === BLOCK)!;
    const solid = s.lines.find((l) => l.itemId === SOLID)!;
    expect(block.deliveredQty).toBe(20_000);
    expect(block.remainingQty).toBe(80_000);
    expect(block.remainingValue).toBe(24_000_000);
    expect(block.deliveredBp).toBe(2000);
    expect(solid.remainingQty).toBe(0);
  });

  it('does not alert just below 30% unbilled', () => {
    // delivered 119,999.99 EGP, nothing invoiced
    const s = computeOrderStatus(lines, [{ itemId: BLOCK, qty: 39_999, unitPrice: 300_000 }], []);
    expect(s.unbilledValue).toBe(11_999_700);
    expect(s.alerts.find((a) => a.code === 'UNBILLED_THRESHOLD')).toBeUndefined();
  });

  it('alerts when unbilled reaches exactly 30%', () => {
    const s = computeOrderStatus(lines, [{ itemId: BLOCK, qty: 40_000, unitPrice: 300_000 }], []);
    expect(s.unbilledValue).toBe(12_000_000);
    expect(s.unbilledBp).toBe(3000);
    expect(s.alerts[0].code).toBe('UNBILLED_THRESHOLD');
  });

  it('clears the alert once invoiced', () => {
    const s = computeOrderStatus(
      lines,
      [{ itemId: BLOCK, qty: 60_000, unitPrice: 300_000 }],
      [{ itemId: BLOCK, qty: 40_000, amount: 12_000_000 }],
    );
    expect(s.unbilledValue).toBe(6_000_000);
    expect(s.unbilledBp).toBe(1500);
    expect(s.alerts).toEqual([]);
  });

  it('honours a different threshold from policy', () => {
    const s = computeOrderStatus(lines, [{ itemId: BLOCK, qty: 20_000, unitPrice: 300_000 }], [], { unbilledAlertBp: 1500 });
    expect(s.alerts[0].code).toBe('UNBILLED_THRESHOLD');
  });

  it('flags over-delivery and keeps remaining at zero', () => {
    const s = computeOrderStatus(lines, [{ itemId: SOLID, qty: 52_000, unitPrice: 200_000 }], []);
    const solid = s.lines.find((l) => l.itemId === SOLID)!;
    expect(solid.remainingQty).toBe(0);
    expect(solid.overQty).toBe(2_000);
    expect(s.alerts.map((a) => a.code)).toContain('OVER_DELIVERY');
  });

  it('flags any price difference from the order price', () => {
    const s = computeOrderStatus(lines, [
      { itemId: BLOCK, qty: 1_000, unitPrice: 300_000 },
      { itemId: BLOCK, qty: 1_000, unitPrice: 299_999 },
    ], []);
    const a = s.alerts.find((x) => x.code === 'PRICE_DIFF')!;
    expect(a.itemId).toBe(BLOCK);
    expect(s.lines[0].priceDiffCount).toBe(1);
    // delivered value uses the actual delivery prices
    expect(s.deliveredValue).toBe(300_000 + 299_999);
  });

  it('flags deliveries of items outside the order', () => {
    const s = computeOrderStatus(lines, [{ itemId: 'interlock', qty: 1_000, unitPrice: 10_000 }], []);
    expect(s.alerts[0].code).toBe('ITEM_NOT_IN_ORDER');
    expect(s.orderedValue).toBe(40_000_000);
  });

  it('flags invoicing more than delivered', () => {
    const s = computeOrderStatus(lines, [], [{ itemId: BLOCK, qty: 1_000, amount: 300_000 }]);
    expect(s.alerts.map((a) => a.code)).toContain('OVER_INVOICED');
    expect(s.unbilledValue).toBe(0);
  });

  it('is complete when every ordered item is fully delivered', () => {
    const s = computeOrderStatus(lines, [
      { itemId: BLOCK, qty: 100_000, unitPrice: 300_000 },
      { itemId: SOLID, qty: 50_000, unitPrice: 200_000 },
    ], [
      { itemId: BLOCK, qty: 100_000, amount: 30_000_000 },
      { itemId: SOLID, qty: 50_000, amount: 10_000_000 },
    ]);
    expect(s.complete).toBe(true);
    expect(s.remainingValue).toBe(0);
    expect(s.alerts).toEqual([]);
  });
});

describe('checkDelivery', () => {
  it('passes a normal delivery', () => {
    const c = checkDelivery(lines, [], [], { itemId: BLOCK, qty: 10_000, unitPrice: 300_000 });
    expect(c.alerts).toEqual([]);
    expect(c.reasonRequired).toBe(false);
    expect(c.after.lines[0].remainingQty).toBe(90_000);
  });

  it('requires a reason for over-delivery', () => {
    const c = checkDelivery(lines, [{ itemId: SOLID, qty: 49_000, unitPrice: 200_000 }], [], {
      itemId: SOLID, qty: 2_000, unitPrice: 200_000,
    });
    expect(c.alerts.map((a) => a.code)).toEqual(['OVER_DELIVERY']);
    expect(c.reasonRequired).toBe(true);
  });

  it('warns on price difference without requiring a reason', () => {
    const c = checkDelivery(lines, [], [], { itemId: BLOCK, qty: 1_000, unitPrice: 310_000 });
    expect(c.alerts.map((a) => a.code)).toEqual(['PRICE_DIFF']);
    expect(c.reasonRequired).toBe(false);
  });

  it('requires a reason for an item not in the order', () => {
    const c = checkDelivery(lines, [], [], { itemId: 'interlock', qty: 1_000, unitPrice: 10_000 });
    expect(c.alerts[0].code).toBe('ITEM_NOT_IN_ORDER');
    expect(c.reasonRequired).toBe(true);
  });

  it('warns when the delivery pushes unbilled to 30%', () => {
    const c = checkDelivery(lines, [{ itemId: BLOCK, qty: 30_000, unitPrice: 300_000 }], [], {
      itemId: BLOCK, qty: 10_000, unitPrice: 300_000,
    });
    expect(c.alerts.map((a) => a.code)).toEqual(['UNBILLED_THRESHOLD']);
  });
});

describe('validation and price lock', () => {
  it('validates lines', () => {
    const errors = validateOrderLines([
      { itemId: BLOCK, qty: 0, unitPrice: 100 },
      { itemId: BLOCK, qty: 1, unitPrice: 0 },
      { itemId: '', qty: 1, unitPrice: 1 },
    ]);
    expect(errors.map((e) => `${e.index}:${e.field}`)).toEqual(['0:qty', '1:itemId', '1:unitPrice', '2:itemId']);
  });
  it('locks the price after the first delivery', () => {
    expect(canChangeLinePrice(0)).toBe(true);
    expect(canChangeLinePrice(1)).toBe(false);
  });
});
