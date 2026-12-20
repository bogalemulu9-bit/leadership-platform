import { DEFAULT_CHECKLIST, kpiPercent } from '@blp/shared';
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

const day = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Region > Area 1 (B11, B12), Area 2 (B21, B22). */
async function team() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region', undefined, `SR${Date.now() % 100000}`);
  const sfx = Math.random().toString(36).slice(2, 6).toUpperCase();
  const a1 = await newUnit(bank.adminToken, 'Area 1', region.id);
  const a2 = await newUnit(bank.adminToken, 'Area 2', region.id);
  const b11 = await newUnit(bank.adminToken, 'Branch 11', a1.id, `B11${sfx}`);
  const b12 = await newUnit(bank.adminToken, 'Branch 12', a1.id, `B12${sfx}`);
  const b21 = await newUnit(bank.adminToken, 'Branch 21', a2.id, `B21${sfx}`);
  const b22 = await newUnit(bank.adminToken, 'Branch 22', a2.id, `B22${sfx}`);
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director' });
  const am1 = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: a1.id, fullName: 'Area Manager 1' });
  const bm11 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: b11.id, fullName: 'Manager 11' });
  const bm21 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: b21.id, fullName: 'Manager 21' });
  const officer = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: b11.id, fullName: 'Officer 11' });
  const code = (b: string) => `${b}${sfx}`;
  return { bank, units: { region, a1, a2, b11, b12, b21, b22 }, director, am1, bm11, bm21, officer, code };
}

const csv = (lines: string[]) => Buffer.from(lines.join('\n'));
function preview(token: string, kind: string, file: Buffer, name: string, periodDate?: string) {
  const r = api().post('/api/v1/uploads/preview').set(bearer(token)).field('kind', kind);
  if (periodDate) r.field('periodDate', periodDate);
  return r.attach('file', file, { filename: name });
}
const binary = (r: any, cb: any) => {
  const c: Buffer[] = [];
  r.on('data', (x: Buffer) => c.push(x));
  r.on('end', () => cb(null, Buffer.concat(c)));
};

describe('rules', () => {
  it('computes % of plan the same way for higher- and lower-is-better KPIs', () => {
    expect(kpiPercent(1000, 850, true)).toBe(85);
    expect(kpiPercent(5, 8, false)).toBe(62.5); // NPL above plan is bad
    expect(kpiPercent(5, 4, false)).toBe(125);
    expect(DEFAULT_CHECKLIST).toHaveLength(15);
  });
});

describe('KPI upload and dashboard', () => {
  it('previews errors per row, imports good rows, and flags branches below 90%', async () => {
    const t = await team();
    const link = await api().post('/api/v1/uploads/template-link').set(bearer(t.director.token)).send({ kind: 'kpi' }).expect(200);
    const tpl = await api()
      .get(link.body.data.url.replace(/^https?:\/\/[^/]+/, ''))
      .buffer(true)
      .parse(binary)
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl.body);
    const ws = wb.worksheets[0];
    expect(ws.getRow(1).getCell(1).value).toBe('Branch code');
    expect(ws.getRow(1).getCell(3).value).toBe('Deposits plan');
    expect(ws.rowCount).toBe(5); // header + 4 branches

    const file = csv([
      'Branch code,Deposits plan,Deposits actual,NPL ratio plan,NPL ratio actual',
      `${t.code('B11')},"1,000",850,5,4`,
      `${t.code('B12')},1000,1200,5,8`,
      `${t.code('B21')},1000,950,5,5`,
      'ZZZ,1,1,1,1',
      `${t.code('B11')},1,1,1,1`,
      `${t.code('B22')},abc,1,1,1`,
    ]);
    const p = await preview(t.director.token, 'kpi', file, 'week.csv').expect(201);
    expect(p.body.data.okCount).toBe(3);
    expect(p.body.data.errorCount).toBe(3);
    const msgs = p.body.data.errors.map((e: any) => e.message);
    expect(msgs).toContain('No branch with code ZZZ');
    expect(msgs).toContain('Branch 11 appears twice');
    expect(msgs).toContain('Deposits plan is not a number');

    const imp = await api().post(`/api/v1/uploads/${p.body.data.id}/import`).set(bearer(t.director.token)).expect(200);
    expect(imp.body.data.skipped).toBe(3);
    await api().post(`/api/v1/uploads/${p.body.data.id}/import`).set(bearer(t.director.token)).expect(409);

    const d = await api().get('/api/v1/dashboard/branches').set(bearer(t.director.token)).expect(200);
    const by = (n: string) => d.body.data.branches.find((b: any) => b.name === n);
    expect(by('Branch 11').values.deposits.pct).toBe(85);
    expect(by('Branch 11').flags).toEqual(['deposits']);
    expect(by('Branch 12').flags).toEqual(['npl_ratio']);
    expect(by('Branch 21').flagged).toBe(false);
    expect(d.body.data.flaggedCount).toBe(2);
    expect(d.body.data.totals.deposits).toEqual({ plan: 3000, actual: 3000, pct: 100 });
    expect(d.body.data.totals.npl_ratio.actual).toBe(5.67); // percentages are averaged, not added
    const area1 = d.body.data.areas.find((a: any) => a.name === 'Area 1');
    expect(area1.flaggedCount).toBe(2);

    const today = await api().get('/api/v1/today').set(bearer(t.director.token)).expect(200);
    expect(today.body.data.counters.flaggedBranches).toBe(2);
    expect(today.body.data.flaggedBranches.map((b: any) => [b.name, b.worst])).toEqual([
      ['Branch 12', 62.5],
      ['Branch 11', 85],
    ]); // worst miss first
  });

  it('keeps uploads and the dashboard inside the user’s area', async () => {
    const t = await team();
    const p = await preview(
      t.am1.token,
      'kpi',
      csv(['Branch code,Deposits plan,Deposits actual', `${t.code('B11')},100,100`, `${t.code('B21')},100,100`]),
      'a.csv',
    ).expect(201);
    expect(p.body.data.errors[0].message).toBe('Branch 21 is outside your area');
    await api().post(`/api/v1/uploads/${p.body.data.id}/import`).set(bearer(t.am1.token)).expect(200);
    const d = await api().get('/api/v1/dashboard/branches').set(bearer(t.am1.token)).expect(200);
    expect(d.body.data.branches.map((b: any) => b.name)).toEqual(['Branch 11', 'Branch 12']);
    // Branch managers can view, not upload; officers do not see the dashboard.
    await preview(t.bm11.token, 'kpi', csv(['a,b']), 'x.csv').expect(403);
    await api().get('/api/v1/dashboard/branches').set(bearer(t.officer.token)).expect(403);
    await api().get(`/api/v1/dashboard/branches/${t.units.b21.id}`).set(bearer(t.am1.token)).expect(404);
    // Another bank's admin cannot see this bank's upload.
    const other = await newBank();
    await api().post(`/api/v1/uploads/${p.body.data.id}/import`).set(bearer(other.adminToken)).expect(404);
  });

  it('reads the bank’s own column names from .xlsx and shows the trend', async () => {
    const t = await team();
    await api()
      .put('/api/v1/branch-settings/mappings/kpi')
      .set(bearer(t.bank.adminToken))
      .send({ mapping: { 'deposits.actual': 'Total Deposit (Actual)', branchCode: 'Br. Code' } })
      .expect(200);
    for (const [period, actual] of [
      [day(-7), 900],
      [day(0), 990],
    ] as const) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Data');
      ws.addRow(['Weekly performance report']); // title line above the header
      ws.addRow(['Br. Code', 'Deposits plan', 'Total Deposit (Actual)']);
      ws.addRow([t.code('B11'), 1000, actual]);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      const p = await preview(t.bank.adminToken, 'kpi', buf, 'report.xlsx', period).expect(201);
      expect(p.body.data.okCount).toBe(1);
      await api().post(`/api/v1/uploads/${p.body.data.id}/import`).set(bearer(t.bank.adminToken)).expect(200);
    }
    const tr = await api().get(`/api/v1/dashboard/branches/${t.units.b11.id}`).set(bearer(t.director.token)).expect(200);
    const dep = tr.body.data.series.find((s: any) => s.key === 'deposits');
    expect(dep.points.map((p: any) => p.pct)).toEqual([90, 99]);
    const d = await api().get('/api/v1/dashboard/branches').set(bearer(t.director.token)).expect(200);
    expect(d.body.data.branches.find((b: any) => b.name === 'Branch 11').change.deposits).toBe(9);
  });
});

describe('watchlist', () => {
  it('imports loans, resolves repaid ones on the next upload, and refuses account numbers', async () => {
    const t = await team();
    const head = 'Branch code,Borrower name,Amount,Days overdue,Next action,Next action date';
    const p1 = await preview(
      t.director.token,
      'watchlist',
      csv([
        head,
        `${t.code('B11')},Abebe Trading PLC,"1,500,000",120,Visit the site,${day(3)}`,
        `${t.code('B11')},Sara Bekele,200000,45,,`,
        `${t.code('B21')},1000234567891,50000,30,,`,
      ]),
      'w.csv',
    ).expect(201);
    expect(p1.body.data.errors[0].message).toBe('Looks like an account number. Enter the name only.');
    await api().post(`/api/v1/uploads/${p1.body.data.id}/import`).set(bearer(t.director.token)).expect(200);

    const p2 = await preview(t.director.token, 'watchlist', csv([head, `${t.code('B11')},abebe trading plc,1400000,127,,`]), 'w2.csv').expect(201);
    const i2 = await api().post(`/api/v1/uploads/${p2.body.data.id}/import`).set(bearer(t.director.token)).expect(200);
    expect(i2.body.data.resolved).toBe(1); // Sara Bekele no longer overdue

    const list = await api().get('/api/v1/watchlist').set(bearer(t.bm11.token)).expect(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0]).toMatchObject({ borrowerName: 'Abebe Trading PLC', amount: 1400000, daysOverdue: 127, nextAction: 'Visit the site' });
    expect(list.body.data.total.over90).toBe(1);

    await api()
      .post('/api/v1/watchlist')
      .set(bearer(t.bm11.token))
      .send({ orgUnitId: t.units.b11.id, borrowerName: 'Acct 1000 2345 6789', amount: 10 })
      .expect(422);
    await api().post('/api/v1/watchlist').set(bearer(t.bm11.token)).send({ orgUnitId: t.units.b21.id, borrowerName: 'Someone', amount: 10 }).expect(422);
    const other = await api().get('/api/v1/watchlist').set(bearer(t.bm21.token)).expect(200);
    expect(other.body.data.items).toHaveLength(0);
    await api().get('/api/v1/watchlist').set(bearer(t.officer.token)).expect(403);
  });
});

describe('visits and findings', () => {
  it('records a visit, scores it, tells the branch, and turns an issue into a finding closed with a note', async () => {
    const t = await team();
    const v = await api()
      .post('/api/v1/visits')
      .set(bearer(t.am1.token))
      .send({ orgUnitId: t.units.b11.id, plannedDate: day(0) })
      .expect(201);
    await api()
      .post('/api/v1/visits')
      .set(bearer(t.am1.token))
      .send({ orgUnitId: t.units.b21.id, plannedDate: day(0) })
      .expect(422);
    const id = v.body.data.id;
    const keys = DEFAULT_CHECKLIST.map((i) => i.key);
    await api()
      .put(`/api/v1/visits/${id}/answers`)
      .set(bearer(t.am1.token))
      .send({ answers: [{ itemKey: keys[0], answer: 'issue' }] })
      .expect(422);
    await api()
      .put(`/api/v1/visits/${id}/answers`)
      .set(bearer(t.am1.token))
      .send({ answers: keys.slice(0, 10).map((k) => ({ itemKey: k, answer: 'ok' })) })
      .expect(200);
    await api().post(`/api/v1/visits/${id}/complete`).set(bearer(t.am1.token)).send({}).expect(422);
    await api()
      .put(`/api/v1/visits/${id}/answers`)
      .set(bearer(t.am1.token))
      .send({
        answers: [
          { itemKey: keys[0], answer: 'issue', note: 'Short by 2,000' },
          { itemKey: keys[9], answer: 'issue', note: 'Camera 3 off' },
          { itemKey: keys[14], answer: 'na' },
          ...keys.slice(10, 14).map((k) => ({ itemKey: k, answer: 'ok' })),
        ],
      })
      .expect(200);
    const done = await api().post(`/api/v1/visits/${id}/complete`).set(bearer(t.am1.token)).send({}).expect(200);
    expect(done.body.data).toEqual({ score: 85.7, issues: 2 }); // 12 OK of 14 answered (1 N/A)

    const n = await api().get('/api/v1/notifications').set(bearer(t.bm11.token));
    expect(n.body.items[0].title).toBe('Visit report: Branch 11 scored 85.7%');
    const seen = await api().get(`/api/v1/visits/${id}`).set(bearer(t.bm11.token)).expect(200);
    expect(seen.body.data.canEdit).toBe(false);
    await api().put(`/api/v1/visits/${id}/answers`).set(bearer(t.bm11.token)).send({ answers: [] }).expect(403);

    const f = await api()
      .post(`/api/v1/visits/${id}/issues/${keys[0]}/finding`)
      .set(bearer(t.am1.token))
      .send({ assigneeId: t.bm11.id, dueDate: day(-1), severity: 'high' })
      .expect(201);
    const mine = await api().get('/api/v1/findings?mine=1').set(bearer(t.bm11.token)).expect(200);
    expect(mine.body.items[0]).toMatchObject({ id: f.body.data.id, severity: 'high', overdue: true });
    const today = await api().get('/api/v1/today').set(bearer(t.bm11.token)).expect(200);
    expect(today.body.data.findingsDue[0].id).toBe(f.body.data.id);
    await api().get(`/api/v1/findings/${f.body.data.id}`).set(bearer(t.bm21.token)).expect(404);

    await api().post(`/api/v1/findings/${f.body.data.id}/status`).set(bearer(t.bm11.token)).send({ status: 'closed' }).expect(422);
    await api()
      .post(`/api/v1/findings/${f.body.data.id}/status`)
      .set(bearer(t.bm11.token))
      .send({ status: 'closed', closingNote: 'Recounted; difference found and corrected' })
      .expect(200);
    const back = await api().get('/api/v1/notifications').set(bearer(t.am1.token));
    expect(back.body.items[0].title).toBe('Finding closed: Branch 11');
    const task = await api()
      .post(`/api/v1/visits/${id}/issues/${keys[9]}/task`)
      .set(bearer(t.am1.token))
      .send({ assigneeId: t.bm11.id, dueDate: day(2) })
      .expect(201);
    expect(task.body.data.sourceType).toBe('visit');
  });
});

describe('key customers and staff records', () => {
  it('shares key customers in the area and keeps staff records for the author only', async () => {
    const t = await team();
    await api().post('/api/v1/customers').set(bearer(t.bm11.token)).send({ orgUnitId: t.units.b11.id, name: 'Account 1000123456789' }).expect(422);
    const c = await api()
      .post('/api/v1/customers')
      .set(bearer(t.bm11.token))
      .send({ orgUnitId: t.units.b11.id, name: 'Hawassa Coffee Union', phone: '+251 91 123 4567', relationship: 'both', nextContactDate: day(-2) })
      .expect(201);
    const due = await api().get('/api/v1/customers?due=1').set(bearer(t.bm11.token)).expect(200);
    expect(due.body.items[0].contactDue).toBe(true);
    const called = await api()
      .post(`/api/v1/customers/${c.body.data.id}/contacted`)
      .set(bearer(t.bm11.token))
      .send({ nextInDays: 14, note: 'Asked about the new loan' })
      .expect(200);
    expect(called.body.data.nextContactDate).toBe(day(14));
    expect((await api().get('/api/v1/customers').set(bearer(t.director.token))).body.items).toHaveLength(1);
    expect((await api().get('/api/v1/customers').set(bearer(t.bm21.token))).body.items).toHaveLength(0);

    const r = await api()
      .post('/api/v1/staff/records')
      .set(bearer(t.director.token))
      .send({ employeeUserId: t.bm11.id, type: 'mistake', whatHappened: 'Late cash report three times', actionTaken: 'first_warning', followUpDate: day(-1) })
      .expect(201);
    expect(r.body.data.employeeName).toBe('Manager 11');
    const list = await api().get('/api/v1/staff').set(bearer(t.director.token)).expect(200);
    expect(list.body.items[0]).toMatchObject({ employeeName: 'Manager 11', total: 1, warnings: 1, followUpDue: true });
    const today = await api().get('/api/v1/today').set(bearer(t.director.token)).expect(200);
    expect(today.body.data.followUps.map((f: any) => f.title)).toContain('Follow up with Manager 11');

    // Nobody else: not the person, not their manager, not the Bank Admin.
    expect((await api().get('/api/v1/staff').set(bearer(t.bm11.token))).body.items).toHaveLength(0);
    expect((await api().get('/api/v1/staff').set(bearer(t.am1.token))).body.items).toHaveLength(0);
    await api().patch(`/api/v1/staff/records/${r.body.data.id}`).set(bearer(t.am1.token)).send({ status: 'closed' }).expect(404);
    await api().get('/api/v1/staff').set(bearer(t.bank.adminToken)).expect(403);
    const audit = await api().get('/api/v1/admin/audit-log').set(bearer(t.bank.adminToken));
    expect(JSON.stringify(audit.body)).not.toContain('Late cash report');
  });
});
