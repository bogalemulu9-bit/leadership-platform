import ExcelJS from 'exceljs';
import { AppError } from '../../lib/errors';

export type Cell = string | number | Date | null;

/** Read the first sheet of an .xlsx, or a .csv, into a header row and data rows. */
export async function readTable(buf: Buffer, fileName: string): Promise<{ headers: string[]; rows: Cell[][] }> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) return fromMatrix(parseCsv(buf.toString('utf8').replace(/^﻿/, '')));
  if (!lower.endsWith('.xlsx')) throw new AppError('VALIDATION_ERROR', 'Upload an Excel file (.xlsx) or a .csv file', { file: 'Use .xlsx or .csv' });
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as any);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This Excel file could not be read. Save it again as .xlsx and retry.', { file: 'Unreadable' });
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new AppError('VALIDATION_ERROR', 'The file has no sheets', { file: 'Empty' });
  const matrix: Cell[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals: Cell[] = [];
    for (let c = 1; c <= Math.max(ws.columnCount, row.cellCount); c++) vals.push(cellValue(row.getCell(c).value));
    matrix.push(vals);
  });
  return fromMatrix(matrix);
}

function cellValue(v: ExcelJS.CellValue): Cell {
  if (v == null) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (v instanceof Date) return v;
  if (typeof v === 'boolean') return String(v);
  const o = v as any;
  if ('result' in o) return cellValue(o.result); // formula
  if ('richText' in o) return o.richText.map((r: any) => r.text).join('');
  if ('text' in o) return String(o.text); // hyperlink
  return String(v);
}

function fromMatrix(m: Cell[][]) {
  // The header is the first row with at least two filled cells (files often start with a title line).
  const start = m.findIndex((r) => r.filter((c) => c !== null && String(c).trim() !== '').length >= 2);
  if (start < 0) throw new AppError('VALIDATION_ERROR', 'The file has no header row', { file: 'No header' });
  const headers = m[start].map((h) => (h == null ? '' : String(h).trim()));
  const rows = m.slice(start + 1).filter((r) => r.some((c) => c !== null && String(c).trim() !== ''));
  return { headers, rows };
}

/** Small CSV reader: commas or semicolons, quoted fields, "" inside quotes. */
export function parseCsv(text: string): Cell[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: Cell[][] = [];
  let row: Cell[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field === '' ? null : field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field === '' ? null : field);
      out.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field === '' ? null : field);
    out.push(row);
  }
  return out;
}

export const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');

/** "1,250,000.50", "12.5%", "(300)" -> number; empty -> null; anything else -> NaN. */
export function toNumber(c: Cell): number | null {
  if (c == null) return null;
  if (typeof c === 'number') return c;
  const s = String(c).trim();
  if (!s || s === '-') return null;
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[(),\s%]|ETB|Br/gi, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** Excel date, YYYY-MM-DD, DD/MM/YYYY -> YYYY-MM-DD; empty -> null; bad -> 'invalid'. */
export function toIsoDate(c: Cell): string | null | 'invalid' {
  if (c == null || String(c).trim() === '') return null;
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  if (typeof c === 'number') return new Date(Math.round((c - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = String(c).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return 'invalid';
}
