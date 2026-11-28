import { describe, it, expect } from 'vitest';
import { netOfVat, computeOrderStatus, checkDelivery } from '../src';

describe('netOfVat', () => {
  it('removes VAT from a tax-inclusive amount', () => {
    expect(netOfVat(114_00, 1400)).toBe(100_00);
    expect(netOfVat(1_140_000, 1400)).toBe(1_000_000);
    // 100.00 incl. 14% → 87.719… → 87.72
    expect(netOfVat(10_000, 1400)).toBe(8_772);
    expect(netOfVat(5_000, 0)).toBe(5_000);
  });
  it('rejects bad input', () => {
    expect(() => netOfVat(1.5, 1400)).toThrow();
    expect(() => netOfVat(100, -1)).toThrow();
  });
});

describe('orders priced including VAT', () => {
  const B = 'block';
  // 100 thousand × 3,420 incl. 14% = 342,000 gross → 300,000 net
  const lines = [{ itemId: B, qty: 100_000, unitPrice: 342_000 }];
  const incl = { unbilledAlertBp: 3000, pricesIncludeVat: true, vatBp: 1400 };

  it('computes order, delivered and remaining values before VAT', () => {
    const s = computeOrderStatus(lines, [{ itemId: B, qty: 20_000, unitPrice: 342_000 }], [], incl);
    expect(s.orderedValue).toBe(30_000_000);
    expect(s.deliveredValue).toBe(6_000_000);
    expect(s.remainingValue).toBe(24_000_000);
  });

  it('compares unbilled (before VAT) with invoices recorded before VAT', () => {
    const s = computeOrderStatus(
      lines,
      [{ itemId: B, qty: 40_000, unitPrice: 342_000 }],
      [{ itemId: B, qty: 10_000, amount: 3_000_000 }],
      incl,
    );
    // delivered 120,000 net − invoiced 30,000 = 90,000 = 30% of 300,000
    expect(s.unbilledValue).toBe(9_000_000);
    expect(s.unbilledBp).toBe(3000);
    expect(s.alerts[0].code).toBe('UNBILLED_THRESHOLD');
  });

  it('gives the same ratio as the same order entered before VAT', () => {
    const excl = computeOrderStatus([{ itemId: B, qty: 100_000, unitPrice: 300_000 }], [{ itemId: B, qty: 35_000, unitPrice: 300_000 }], []);
    const inc = computeOrderStatus(lines, [{ itemId: B, qty: 35_000, unitPrice: 342_000 }], [], incl);
    expect(inc.unbilledBp).toBe(excl.unbilledBp);
    expect(inc.orderedValue).toBe(excl.orderedValue);
  });

  it('still flags a price difference in the entered basis', () => {
    const c = checkDelivery(lines, [], [], { itemId: B, qty: 1_000, unitPrice: 300_000 }, incl);
    expect(c.alerts.map((a) => a.code)).toContain('PRICE_DIFF');
  });
});
