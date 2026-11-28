import { describe, it, expect } from 'vitest';
import { cleanName, nameKey, looseKey, findDuplicateGroups, normalizePhone, isValidMobile } from '../src/names';

describe('nameKey', () => {
  it('ignores extra and trailing spaces (cash accounts split in the Excel file)', () => {
    expect(nameKey('بنك اهلى ')).toBe(nameKey('بنك اهلى'));
    expect(nameKey('خزينة رئيسية ')).toBe(nameKey('خزينة رئيسية'));
    expect(nameKey('بنك cib ')).toBe(nameKey('بنك CIB'));
    expect(nameKey('بلوك مصمت  20*20*40')).toBe(nameKey('بلوك مصمت 20*20*40'));
  });
  it('unifies ta marbuta, alef maqsura and hamza forms', () => {
    expect(nameKey('مدينه النور')).toBe(nameKey('مدينة النور'));
    expect(nameKey('مدينتى')).toBe(nameKey('مدينتي'));
    expect(nameKey('أبو قورة')).toBe(nameKey('ابو قوره'));
  });
  it('ignores spaces between numbers and words', () => {
    expect(nameKey('6مليون')).toBe(nameKey('6 مليون'));
    expect(nameKey('800فدان')).toBe(nameKey('800 فدان '));
  });
  it('treats × and spaces around * as the same size notation', () => {
    expect(nameKey('مصمت 6×12×25')).toBe(nameKey(' مصمت 6*12*25'));
    expect(nameKey('انترلوك باركية 8 *10*20')).toBe(nameKey('انترلوك باركية 8*10*20'));
  });
  it('keeps different names different', () => {
    expect(nameKey('بنك اهلى')).not.toBe(nameKey('بنك cib'));
    expect(nameKey('بلوك 20*20*40')).not.toBe(nameKey('بلوك 25*20*40'));
  });
  it('converts Arabic-Indic digits', () => {
    expect(nameKey('بلوك ٢٠*٢٠*٤٠')).toBe(nameKey('بلوك 20*20*40'));
  });
});

describe('cleanName', () => {
  it('trims and collapses spaces but keeps spelling', () => {
    expect(cleanName('  بنك   اهلى ')).toBe('بنك اهلى');
    expect(cleanName('مدينه النور')).toBe('مدينه النور');
  });
});

describe('findDuplicateGroups', () => {
  it('finds the duplicated cash accounts from the Excel file', () => {
    const groups = findDuplicateGroups([
      { id: '1', name: 'خزينة رئيسية ' }, { id: '2', name: 'خزينة رئيسية' },
      { id: '3', name: 'بنك اهلى' }, { id: '4', name: 'بنك اهلى ' },
      { id: '5', name: 'بنك cib ' }, { id: '6', name: 'بنك cib' },
      { id: '7', name: 'البنك الافريقي' },
    ]);
    expect(groups.filter((g) => g.kind === 'same').map((g) => g.codes.map((c) => c.id))).toEqual([['1', '2'], ['3', '4'], ['5', '6']]);
    expect(groups.some((g) => g.codes.some((c) => c.id === '7'))).toBe(false);
  });
  it('marks names that differ only by a space as similar, for a person to decide', () => {
    const groups = findDuplicateGroups([{ id: 'a', name: 'عبد الحميد' }, { id: 'b', name: 'عبدالحميد' }]);
    expect(groups).toEqual([{ kind: 'similar', key: looseKey('عبد الحميد'), codes: [{ id: 'a', name: 'عبد الحميد' }, { id: 'b', name: 'عبدالحميد' }] }]);
  });
  it('returns nothing for a clean list', () => {
    expect(findDuplicateGroups([{ id: '1', name: 'سن' }, { id: '2', name: 'رمل' }])).toEqual([]);
  });
});

describe('normalizePhone', () => {
  it('restores the leading zero lost by Excel', () => {
    expect(normalizePhone(1119992499)).toBe('01119992499');
    expect(normalizePhone('01001019912')).toBe('01001019912');
  });
  it('treats بدون and empty as no number', () => {
    expect(normalizePhone('بدون')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
  it('accepts international and Arabic-digit forms', () => {
    expect(normalizePhone('+20 111 999 2499')).toBe('01119992499');
    expect(normalizePhone('٠١١١٩٩٩٢٤٩٩')).toBe('01119992499');
  });
  it('validates Egyptian mobiles', () => {
    expect(isValidMobile('01119992499')).toBe(true);
    expect(isValidMobile('0223456789')).toBe(false);
  });
});
