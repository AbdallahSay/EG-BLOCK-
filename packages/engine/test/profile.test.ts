import { describe, it, expect } from 'vitest';
import { rollupOrders } from '../src/profile';
import { unitFromLabel, UNIT_LABELS } from '../src/units';

const o = (p: Partial<Parameters<typeof rollupOrders>[0][number]>) => ({
  orderedValue: 0, deliveredValue: 0, invoicedValue: 0, unbilledValue: 0, remainingValue: 0, alertCount: 0, closed: false, ...p,
});

describe('rollupOrders', () => {
  it('adds up orders of a project', () => {
    const r = rollupOrders([
      o({ orderedValue: 100_000_00, deliveredValue: 40_000_00, invoicedValue: 10_000_00, unbilledValue: 30_000_00, remainingValue: 60_000_00, alertCount: 1 }),
      o({ orderedValue: 50_000_00, deliveredValue: 50_000_00, invoicedValue: 50_000_00, unbilledValue: 0, remainingValue: 0, closed: true }),
    ]);
    expect(r).toMatchObject({ orders: 2, openOrders: 1, alertOrders: 1, orderedValue: 150_000_00, deliveredValue: 90_000_00, invoicedValue: 60_000_00, unbilledValue: 30_000_00, remainingValue: 60_000_00 });
    expect(r.unbilledBp).toBe(3333);
    expect(r.deliveredBp).toBe(6000);
  });
  it('ignores the remaining quantity of closed orders', () => {
    expect(rollupOrders([o({ remainingValue: 5_00, closed: true })]).remainingValue).toBe(0);
  });
  it('is zero for no orders', () => {
    expect(rollupOrders([])).toMatchObject({ orders: 0, orderedValue: 0, unbilledBp: 0, deliveredBp: 0 });
  });
});

describe('units', () => {
  it('reads unit labels', () => {
    expect(unitFromLabel('م3')).toBe('m3');
    expect(unitFromLabel('طن')).toBe('ton');
    expect(unitFromLabel(UNIT_LABELS.thousand_pieces)).toBe('thousand_pieces');
    expect(unitFromLabel('كيلو')).toBeNull();
  });
});
