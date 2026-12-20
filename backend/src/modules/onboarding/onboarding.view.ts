// View: how onboarding data is shaped for answers (DTOs, pages, documents).
import { BANK_ROLE_KEYS } from '@blp/shared';
import ExcelJS from 'exceljs';
import { type Trx } from '../../db/knex';
import { roleLabelMap } from '../../lib/bank';

// ---------------- Template ----------------

export async function buildOnboardingTemplate(trx: Trx, bankId: string): Promise<Buffer> {
  const labels = await roleLabelMap(trx, bankId);
  const units = await trx('org_units as o')
    .leftJoin('org_units as p', 'p.id', 'o.parent_id')
    .where('o.bank_id', bankId)
    .where('o.is_active', true)
    .orderByRaw('nlevel(o.path), o.name')
    .select('o.name', 'o.code', 'p.code as parent_code');
  const wb = new ExcelJS.Workbook();
  const head = (ws: ExcelJS.Worksheet) => {
    const r = ws.getRow(1);
    r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2F5B' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  const s = wb.addWorksheet('Structure');
  s.addRow(['Unit name', 'Code', 'Parent code']);
  if (units.length) for (const u of units) s.addRow([u.name, u.code ?? '', u.parentCode ?? '']);
  else {
    s.addRow(['South Region', 'SR', '']);
    s.addRow(['Hawassa Area', 'SR-A1', 'SR']);
    s.addRow(['Hawassa Piassa Branch', 'SR-A1-B1', 'SR-A1']);
  }
  s.columns = [{ width: 34 }, { width: 16 }, { width: 16 }];
  head(s);
  const p = wb.addWorksheet('People');
  p.addRow(['Full name', 'Email', 'Role', 'Unit code', 'Phone']);
  p.addRow(['Abebe Kebede', 'abebe.kebede@yourbank.com', labels.regional_director, units[0]?.code ?? 'SR', '0911 23 45 67']);
  p.columns = [{ width: 26 }, { width: 32 }, { width: 24 }, { width: 14 }, { width: 18 }];
  head(p);
  const h = wb.addWorksheet('How to fill');
  h.addRows([
    ['Structure: one row per region, area and branch. Parents first is easiest, but any order works.'],
    ['Code: short and unique, for example SR-A1-B3. Branch codes are also used by the weekly KPI file.'],
    ['Parent code: the code of the unit above (empty for the top unit).'],
    ['People: one row per person. Role is one of:'],
    ...BANK_ROLE_KEYS.map((r) => [`   ${labels[r]}`]),
    ['Unit code: where the person works (empty only for Bank Admin and Assistant).'],
    ['Units and people already in the app are kept as they are (matched by code and by email), so the same file can be uploaded again.'],
  ]);
  h.getColumn(1).width = 110;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
