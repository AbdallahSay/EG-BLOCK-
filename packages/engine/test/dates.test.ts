import { describe, it, expect } from 'vitest';
import { parseDateInput, formatArabicDate, addDays } from '../src';

const today = '2026-11-28';

describe('parseDateInput', () => {
  it('completes day/month with the current year', () => {
    expect(parseDateInput('24/11', today)).toBe('2026-11-24');
    expect(parseDateInput('٢٤/١١', today)).toBe('2026-11-24');
    expect(parseDateInput('3-1', '2027-01-10')).toBe('2027-01-03');
  });
  it('uses the previous year when the date would be in the future', () => {
    expect(parseDateInput('15/12', today)).toBe('2025-12-15');
  });
  it('accepts a day only (current month)', () => {
    expect(parseDateInput('5', today)).toBe('2026-11-05');
  });
  it('accepts explicit years', () => {
    expect(parseDateInput('24/11/26', today)).toBe('2026-11-24');
    expect(parseDateInput('1/1/2027', today)).toBe('2027-01-01');
  });
  it('accepts words', () => {
    expect(parseDateInput('اليوم', today)).toBe(today);
    expect(parseDateInput('امس', today)).toBe('2026-11-27');
  });
  it('rejects invalid dates', () => {
    expect(parseDateInput('31/11', today)).toBeNull();
    expect(parseDateInput('29/2/2026', today)).toBeNull();
    expect(parseDateInput('x', today)).toBeNull();
    expect(parseDateInput('', today)).toBeNull();
  });
});

describe('formatArabicDate', () => {
  it('formats with weekday and month names', () => {
    expect(formatArabicDate('2026-11-24')).toBe('الثلاثاء 24 نوفمبر 2026');
    expect(formatArabicDate('2027-01-01')).toBe('الجمعة 1 يناير 2027');
  });
  it('adds days across months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
