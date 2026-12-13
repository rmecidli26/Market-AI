import ExcelJS from 'exceljs';

/**
 * File parsing for imports. SQL files are never executed: only INSERT statements into the three
 * template tables are read as data; every other statement is reported as an error.
 */
export type ImportKind = 'products' | 'batches' | 'sales' | 'prices';
export type Row = Record<string, string | number | null>;

export const TEMPLATES: Record<ImportKind, { columns: string[]; required: string[]; example: Row; help: Record<string, string> }> = {
  products: {
    columns: ['group_code', 'group_name', 'brand', 'category', 'product_name', 'full_name', 'variant', 'sku', 'barcode', 'size_value', 'size_unit', 'purchase_price', 'cost_price', 'selling_price', 'shelf_life_days', 'image_url'],
    required: ['group_code', 'product_name', 'sku', 'selling_price'],
    example: { group_code: 'SIRAB', group_name: 'Sirab su', brand: 'Sirab', category: 'İçkilər', product_name: 'Sirab su', full_name: 'Sirab qazsız su 1.5 L', variant: 'Qazsız', sku: 'SR-STILL-15', barcode: '2000000050003', size_value: 1.5, size_unit: 'l', purchase_price: '0.40', cost_price: '0.45', selling_price: '0.80', shelf_life_days: 365, image_url: '' },
    help: { barcode: 'EAN-13/EAN-8 (check digit verified); several separated by |', size_unit: 'ml, l, g, kg, pcs', purchase_price: 'AZN, e.g. 1.25 or 1,25', image_url: 'Optional: https link to a product photo (shown in the console and in the discount journal). Empty keeps the current photo' },
  },
  batches: {
    columns: ['branch_code', 'sku', 'barcode', 'lot_number', 'serial_number', 'manufactured_on', 'expires_on', 'quantity', 'purchase_price'],
    required: ['branch_code', 'lot_number', 'expires_on', 'quantity'],
    example: { branch_code: 'NRM', sku: 'SR-STILL-15', barcode: '', lot_number: 'L2412-07', serial_number: '', manufactured_on: '2026-10-01', expires_on: '2027-03-01', quantity: 120, purchase_price: '1.10' },
    help: { sku: 'sku or barcode is required', quantity: 'Counted quantity on hand. Lower than the system → adjustment (goes through the suspicious-removal check)', expires_on: 'YYYY-MM-DD or DD.MM.YYYY' },
  },
  sales: {
    columns: ['branch_code', 'sku', 'barcode', 'sold_on', 'quantity', 'unit_price', 'discount', 'unit_cost'],
    required: ['branch_code', 'sold_on', 'quantity', 'unit_price'],
    example: { branch_code: 'NRM', sku: 'SR-STILL-15', barcode: '', sold_on: '2026-12-01', quantity: 24, unit_price: '1.80', discount: '0', unit_cost: '' },
    help: { quantity: 'Daily units sold (history for forecasting; stock is not changed)', discount: 'Total discount given that day, AZN', unit_cost: 'Optional: cost price per unit that day, AZN (empty = current cost). Uploading the same branch, product and day again replaces it' },
  },
  prices: {
    columns: ['sku', 'barcode', 'branch_code', 'price', 'valid_from'],
    required: ['price', 'valid_from'],
    example: { sku: 'SR-STILL-15', barcode: '', branch_code: '', price: '0.85', valid_from: '2026-10-01' },
    help: { sku: 'sku or barcode is required', branch_code: 'Empty = price for every branch', price: 'Shelf price in AZN from that date on', valid_from: 'YYYY-MM-DD; past dates build the price history, the newest date becomes the current price' },
  },
};

const normKey = (k: string) => k.trim().toLowerCase().replace(/[\s-]+/g, '_');

function cellValue(v: ExcelJS.CellValue): string | number | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue((v as any).result);
    if ('text' in v) return String((v as any).text);
    if ('richText' in v) return (v as any).richText.map((t: any) => t.text).join('');
    return String(v);
  }
  return v as string | number;
}

export async function parseXlsx(buf: Buffer): Promise<Row[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const header: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => (header[col] = normKey(String(cellValue(cell.value) ?? ''))));
  const out: Row[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const r: Row = {};
    let any = false;
    header.forEach((h, col) => {
      if (!h) return;
      const v = cellValue(row.getCell(col).value);
      if (v !== null) any = true;
      r[h] = v;
    });
    if (any) out.push(r);
  });
  return out;
}

export function parseCsv(text: string): Row[] {
  const clean = text.replace(/^\uFEFF/, '');
  const first = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const table = splitCsv(clean, sep);
  if (table.length === 0) return [];
  const header = table[0].map(normKey);
  return table
    .slice(1)
    .filter((cells) => cells.some((x) => x.trim() !== ''))
    .map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] === undefined || cells[i].trim() === '' ? null : cells[i].trim()])));
}

function splitCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Reads INSERT INTO products|batches|sales|prices (...) VALUES (...), (...); statements as data. */
export function parseSql(text: string, kind: ImportKind): { rows: Row[]; errors: string[] } {
  const rows: Row[] = [];
  const errors: string[] = [];
  const stmts = splitStatements(text.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, ''));
  for (const [n, stmt] of stmts.entries()) {
    const m = /^\s*INSERT\s+INTO\s+[`"[]?(?:\w+[`"\]]?\.[`"[]?)?(\w+)[`"\]]?\s*\(([^)]*)\)\s*VALUES\s*([\s\S]+)$/i.exec(stmt);
    if (!m) {
      errors.push(`Statement ${n + 1}: only INSERT INTO ${kind} (...) VALUES (...) is accepted; it was ignored and not executed`);
      continue;
    }
    if (m[1].toLowerCase() !== kind) {
      errors.push(`Statement ${n + 1}: table "${m[1]}" is not "${kind}"; ignored`);
      continue;
    }
    const cols = m[2].split(',').map((c) => normKey(c.replace(/[`"[\]]/g, '')));
    for (const tuple of splitTuples(m[3])) {
      const vals = tuple;
      if (vals.length !== cols.length) {
        errors.push(`Statement ${n + 1}: ${vals.length} values for ${cols.length} columns`);
        continue;
      }
      rows.push(Object.fromEntries(cols.map((c, i) => [c, vals[i]])));
    }
  }
  return { rows, errors };
}

function splitStatements(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") {
      if (q && text[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      q = !q;
    }
    if (ch === ';' && !q) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function splitTuples(text: string): (string | number | null)[][] {
  const tuples: (string | number | null)[][] = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (text[i] !== '(') break;
    i++;
    const vals: (string | number | null)[] = [];
    let token = '';
    let isStr = false;
    let inStr = false;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (ch === "'" && text[i + 1] === "'") {
          token += "'";
          i++;
        } else if (ch === "'") inStr = false;
        else token += ch;
        continue;
      }
      if (ch === "'") {
        inStr = true;
        isStr = true;
        token = ''; // whitespace before an opening quote is not part of the value
      } else if (isStr && /\s/.test(ch)) {
        // whitespace after a closing quote is ignored
      } else if (ch === ',' || ch === ')') {
        const t = token.trim();
        vals.push(isStr ? token : /^null$/i.test(t) || t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : t);
        token = '';
        isStr = false;
        if (ch === ')') {
          i++;
          break;
        }
      } else token += ch;
    }
    tuples.push(vals);
  }
  return tuples;
}

/** Accepts YYYY-MM-DD, DD.MM.YYYY, DD/MM/YYYY and Excel serial numbers. */
export function toIsoDate(v: string | number | null): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' || /^\d{5}$/.test(String(v))) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

export async function templateXlsx(kind: ImportKind): Promise<Buffer> {
  const t = TEMPLATES[kind];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind);
  ws.addRow(t.columns);
  ws.addRow(t.columns.map((c) => t.example[c] ?? ''));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 18));
  const help = wb.addWorksheet('help');
  help.addRow(['column', 'required', 'notes']);
  for (const c of t.columns) help.addRow([c, t.required.includes(c) ? 'yes' : '', t.help[c] ?? '']);
  help.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function templateSql(kind: ImportKind): string {
  const t = TEMPLATES[kind];
  const v = t.columns.map((c) => {
    const x = t.example[c];
    return x === null || x === undefined || x === '' ? 'NULL' : typeof x === 'number' ? String(x) : `'${String(x).replace(/'/g, "''")}'`;
  });
  return `-- Market AI ${kind} import. Only INSERT statements into "${kind}" are read; nothing is executed.\nINSERT INTO ${kind} (${t.columns.join(', ')}) VALUES\n  (${v.join(', ')});\n`;
}
