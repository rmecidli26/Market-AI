import { describe, expect, it } from 'vitest';
import { parseCsv, parseSql, parseXlsx, templateSql, templateXlsx, toIsoDate } from '../src/importer/parse';

describe('CSV', () => {
  it('reads comma and semicolon files with quotes and a BOM', () => {
    expect(parseCsv('﻿sku,full_name\nA1,"Süd, 1 L"\n')).toEqual([{ sku: 'A1', full_name: 'Süd, 1 L' }]);
    expect(parseCsv('sku;selling_price\nA1;1,80\n')).toEqual([{ sku: 'A1', selling_price: '1,80' }]);
  });
});

describe('SQL', () => {
  it('reads INSERT rows as data and never accepts other statements', () => {
    const r = parseSql(`-- c\nINSERT INTO sales (branch_code, sku, sold_on, quantity, unit_price) VALUES ('NRM','A1','2026-12-01',5,'1.80'), ('YSL', 'O''Neil', '2026-12-02', 3, NULL);\nDELETE FROM users;\nINSERT INTO users (x) VALUES (1);`, 'sales');
    expect(r.rows).toHaveLength(2);
    expect(r.rows[1]).toMatchObject({ branch_code: 'YSL', sku: "O'Neil", unit_price: null, quantity: 3 });
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0]).toMatch(/not executed/);
  });

  it('round-trips its own template', () => {
    const r = parseSql(templateSql('products'), 'products');
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ sku: 'SR-STILL-15', size_unit: 'l' });
  });
});

describe('Excel', () => {
  it('round-trips its own template', async () => {
    const rows = await parseXlsx(await templateXlsx('batches'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ branch_code: 'NRM', lot_number: 'L2412-07', quantity: 120 });
  });
});

describe('dates', () => {
  it('accepts ISO, Azerbaijani dd.mm.yyyy and Excel serials', () => {
    expect(toIsoDate('2027-03-01')).toBe('2027-03-01');
    expect(toIsoDate('1.3.2027')).toBe('2027-03-01');
    expect(toIsoDate(46447)).toBe('2027-03-01');
    expect(toIsoDate('soon')).toBeNull();
  });
});
