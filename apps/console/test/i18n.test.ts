import { describe, expect, it } from 'vitest';
import { DICTIONARIES, LOCALES, azn, formatDate, formatDateTime, translate } from '../src/lib/i18n';

describe('i18n', () => {
  it('has the same keys in every language and no empty text', () => {
    const az = Object.keys(DICTIONARIES.az).sort();
    for (const l of LOCALES) {
      expect(Object.keys(DICTIONARIES[l]).sort()).toEqual(az);
      expect(Object.values(DICTIONARIES[l]).every((s) => s.trim().length > 0)).toBe(true);
    }
  });

  it('fills variables', () => {
    expect(translate('en', 'd.lastDays', { n: 30 })).toBe('Last 30 days');
  });

  it('formats dates as dd.MM.yyyy HH:mm in Baku time', () => {
    expect(formatDateTime('2026-12-15T10:30:00Z')).toBe('15.12.2026 14:30');
    expect(formatDate('2027-03-01')).toBe('01.03.2027');
  });

  it('formats qapik as AZN', () => {
    expect(azn(123456)).toBe('1 234.56 AZN');
    expect(azn(0)).toBe('0.00 AZN');
  });
});
