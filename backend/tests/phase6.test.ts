import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

const binary = (r: any, cb: any) => {
  const c: Buffer[] = [];
  r.on('data', (x: Buffer) => c.push(x));
  r.on('end', () => cb(null, Buffer.concat(c)));
};
const path = (url: string) => url.replace(/^https?:\/\/[^/]+/, '');

async function onboardingFile(sfx: string, adminEmail: string) {
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('Structure');
  s.addRow(['Unit name', 'Code', 'Parent code']);
  s.addRows([
    ['South Region', `SR${sfx}`, ''],
    ['Hawassa Area', `SR${sfx}-A1`, `SR${sfx}`],
    ['Piassa Branch', `sr${sfx}-a1-b1`, `SR${sfx}-A1`], // codes are not case-sensitive
    ['Lost Branch', `SR${sfx}-X9`, 'NOPE'],
    ['Twin', `SR${sfx}-A1`, `SR${sfx}`],
  ]);
  const p = wb.addWorksheet('People');
  p.addRow(['Full name', 'Email', 'Role', 'Unit code', 'Phone']);
  p.addRows([
    ['Abebe Kebede', `abebe.${sfx}@bank.test`, 'Regional Director', `SR${sfx}`, '0911 23 45 67'],
    ['Sara Bekele', `SARA.${sfx}@bank.test`, 'branch manager', `SR${sfx}-A1-B1`, ''],
    ['No Email', 'not-an-email', 'Branch Officer', `SR${sfx}-A1-B1`, ''],
    ['Odd Role', `odd.${sfx}@bank.test`, 'Chief Wizard', `SR${sfx}`, ''],
    ['Nowhere', `nowhere.${sfx}@bank.test`, 'Branch Officer', 'ZZZ', ''],
    ['The Admin', adminEmail, 'Bank Admin', '', ''],
  ]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('bulk onboarding', () => {
  it('previews, imports structure and people, hands out a welcome list once, and is safe to repeat', async () => {
    const bank = await newBank();
    const sfx = Math.random().toString(36).slice(2, 6).toUpperCase();
    const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: (await newUnit(bank.adminToken, 'Old Region')).id });
    await api().post('/api/v1/onboarding/template-link').set(bearer(director.token)).send({}).expect(403);

    const link = await api().post('/api/v1/onboarding/template-link').set(bearer(bank.adminToken)).send({}).expect(200);
    const tpl = await api().get(path(link.body.data.url)).buffer(true).parse(binary).expect(200);
    const twb = new ExcelJS.Workbook();
    await twb.xlsx.load(tpl.body);
    expect(twb.worksheets.map((w) => w.name)).toEqual(['Structure', 'People', 'How to fill']);

    const file = await onboardingFile(sfx, bank.adminEmail);
    const pv = await api().post('/api/v1/onboarding/preview').set(bearer(bank.adminToken)).attach('file', file, { filename: 'onboarding.xlsx' }).expect(201);
    expect(pv.body.data.units).toEqual({ new: 3, exists: 0, errors: 2 });
    expect(pv.body.data.people).toEqual({ new: 2, exists: 1, errors: 3 });
    const msgs = pv.body.data.errors.map((e: any) => `${e.sheet}:${e.message}`);
    expect(msgs).toEqual(
      expect.arrayContaining([
        'Structure:Parent code NOPE not found',
        `Structure:Code SR${sfx}-A1 appears twice`,
        'People:Email is not valid',
        'People:Role "Chief Wizard" not known',
        'People:Unit code ZZZ not found',
      ]),
    );

    const imp = await api().post(`/api/v1/onboarding/${pv.body.data.id}/import`).set(bearer(bank.adminToken)).send({}).expect(200);
    expect(imp.body.data).toEqual({ unitsCreated: 3, usersCreated: 2, hasWelcomeList: true });
    await api().post(`/api/v1/onboarding/${pv.body.data.id}/import`).set(bearer(bank.adminToken)).send({}).expect(409);

    const units = await api().get('/api/v1/admin/org-units').set(bearer(bank.adminToken)).expect(200);
    const branch = units.body.items.find((u: any) => u.name === 'Piassa Branch');
    expect(branch).toMatchObject({ code: `SR${sfx}-A1-B1`, level: 3 });

    const wl = await api().post(`/api/v1/onboarding/${pv.body.data.id}/welcome-link`).set(bearer(bank.adminToken)).send({}).expect(200);
    const list = await api().get(path(wl.body.data.url)).buffer(true).parse(binary).expect(200);
    const lwb = new ExcelJS.Workbook();
    await lwb.xlsx.load(list.body);
    const row = lwb.worksheets[0].getRow(3).values as any[];
    expect(row[1]).toBe('Sara Bekele');
    expect(row[2]).toBe(`sara.${sfx.toLowerCase()}@bank.test`);
    const signIn = await login(row[2], row[5]);
    expect(signIn.mustChangePassword).toBe(true);

    // Delete the list once handed out.
    await api().delete(`/api/v1/onboarding/${pv.body.data.id}/welcome`).set(bearer(bank.adminToken)).expect(204);
    await api().post(`/api/v1/onboarding/${pv.body.data.id}/welcome-link`).set(bearer(bank.adminToken)).send({}).expect(404);

    // The same file again changes nothing.
    const again = await api().post('/api/v1/onboarding/preview').set(bearer(bank.adminToken)).attach('file', file, { filename: 'onboarding.xlsx' }).expect(201);
    expect(again.body.data.units).toMatchObject({ new: 0, exists: 3 });
    expect(again.body.data.people).toMatchObject({ new: 0, exists: 3 });
  });
});

describe('go-live checklist, feedback, usage, health', () => {
  it('shows what is missing before go-live', async () => {
    const bank = await newBank();
    const empty = await api().get('/api/v1/onboarding/checklist').set(bearer(bank.adminToken)).expect(200);
    expect(empty.body.data.ready).toBe(false);
    const region = await newUnit(bank.adminToken, 'Region');
    await newUnit(bank.adminToken, 'Branch without code', region.id);
    await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const c = await api().get('/api/v1/onboarding/checklist').set(bearer(bank.adminToken)).expect(200);
    const by = (k: string) => c.body.data.items.find((i: any) => i.key === k);
    expect(by('structure').ok).toBe(true);
    expect(by('director').ok).toBe(true);
    expect(by('codes')).toMatchObject({ ok: false, detail: '1 branches without a code (needed for the weekly file)' });
    expect(by('managers').ok).toBe(false);
    expect(c.body.data.ready).toBe(false);
  });

  it('collects feedback per bank, lets the admin answer, and tells the sender', async () => {
    const bank = await newBank();
    const other = await newBank();
    const region = await newUnit(bank.adminToken, 'Region');
    const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: region.id, fullName: 'Pilot Manager' });
    await api().post('/api/v1/feedback').set(bearer(bm.token)).send({ kind: 'problem', message: 'x' }).expect(422);
    const f = await api()
      .post('/api/v1/feedback')
      .set(bearer(bm.token))
      .send({ kind: 'problem', moduleKey: 'letters', message: 'The stamp is too big on the PDF', appInfo: 'web 1.6' })
      .expect(201);
    const n = await api().get('/api/v1/notifications').set(bearer(bank.adminToken));
    expect(n.body.items[0].title).toBe('Feedback (problem) from Pilot Manager');

    await api().get('/api/v1/feedback').set(bearer(bm.token)).expect(403);
    expect((await api().get('/api/v1/feedback').set(bearer(other.adminToken))).body.items).toHaveLength(0);
    const all = await api().get('/api/v1/feedback').set(bearer(bank.superToken)).expect(200);
    expect(all.body.items.some((x: any) => x.id === f.body.data.id)).toBe(true);
    await api().patch(`/api/v1/feedback/${f.body.data.id}`).set(bearer(other.adminToken)).send({ status: 'done' }).expect(404);
    await api()
      .patch(`/api/v1/feedback/${f.body.data.id}`)
      .set(bearer(bank.adminToken))
      .send({ status: 'planned', adminNote: 'Fix in next update' })
      .expect(200);
    const back = await api().get('/api/v1/notifications').set(bearer(bm.token));
    expect(back.body.items[0]).toMatchObject({ title: 'Your feedback is planned', body: 'Fix in next update' });
    const mine = await api().get('/api/v1/feedback/mine').set(bearer(bm.token)).expect(200);
    expect(mine.body.items[0].status).toBe('planned');
  });

  it('reports usage and health', async () => {
    const bank = await newBank();
    const region = await newUnit(bank.adminToken, 'Region');
    const d = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Active Director' });
    await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id, fullName: 'Quiet Manager' });
    await api().post('/api/v1/tasks').set(bearer(d.token)).send({ title: 'Pilot task', dueDate: '2027-01-05' }).expect(201);
    const u = await api().get('/api/v1/onboarding/usage?days=7').set(bearer(bank.adminToken)).expect(200);
    expect(u.body.data.total).toBe(2);
    const active = u.body.data.people.find((p: any) => p.fullName === 'Active Director');
    expect(active.activeDays).toBe(1);
    expect(active.actions).toBeGreaterThanOrEqual(1);
    expect(u.body.data.daily.at(-1).users).toBe(2); // both signed in today (password change)
    const h = await api().get('/api/health').expect(200);
    expect(h.body).toMatchObject({ ok: true, migration: '0027_guide' });
  });
});
