import { describe, it, expect } from 'vitest';
import { parseMoney, parseQty, lineValue, ratioBp, formatMoney, formatQty, formatBp, sum } from '../src';

describe('parsing', () => {
  it('parses money to piasters', () => {
    expect(parseMoney('4300')).toBe(430000);
    expect(parseMoney('4,300.5')).toBe(430050);
    expect(parseMoney('0.005')).toBe(1);
    expect(parseMoney('0.004')).toBe(0);
    expect(parseMoney('٤٣٠٠')).toBe(430000);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
  it('parses quantity to thousandths', () => {
    expect(parseQty('12.5')).toBe(12500);
    expect(parseQty('0.105')).toBe(105);
    expect(parseQty('1.2345')).toBe(1235);
  });
});

describe('lineValue', () => {
  it('multiplies quantity by price without float error', () => {
    // 12.5 thousand pieces × 3,250.00 per thousand = 40,625.00
    expect(lineValue(12500, 325000)).toBe(4062500);
    // 0.1 × 0.3 style float trap: 0.1 thousand × 0.30 → 0.03
    expect(lineValue(100, 30)).toBe(3);
  });
  it('rounds half up to the piaster', () => {
    // 0.005 × 1.00 = 0.005 → 0.01
    expect(lineValue(5, 100)).toBe(1);
    expect(lineValue(4, 100)).toBe(0);
  });
  it('handles large values beyond float precision', () => {
    // 900,000 thousand × 99,999.99 → exact
    expect(lineValue(900_000_000, 9_999_999)).toBe(8_999_999_100_000);
  });
  it('rejects non-integers', () => {
    expect(() => lineValue(1.5, 100)).toThrow();
  });
});

describe('ratio and formatting', () => {
  it('computes basis points', () => {
    expect(ratioBp(30, 100)).toBe(3000);
    expect(ratioBp(1, 3)).toBe(3333);
    expect(ratioBp(2, 3)).toBe(6667);
    expect(ratioBp(5, 0)).toBe(0);
  });
  it('formats', () => {
    expect(formatMoney(430000)).toBe('4,300');
    expect(formatMoney(430050)).toBe('4,300.5');
    expect(formatMoney(-125)).toBe('-1.25');
    expect(formatQty(12500)).toBe('12.5');
    expect(formatQty(1_000_000)).toBe('1,000');
    expect(formatBp(3000)).toBe('30%');
    expect(formatBp(2875)).toBe('28.75%');
  });
  it('sums integers', () => {
    expect(sum([1, 2, 3])).toBe(6);
    expect(() => sum([0.5])).toThrow();
  });
});
