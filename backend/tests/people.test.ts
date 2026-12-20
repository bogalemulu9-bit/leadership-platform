import { beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { api, bearer, login, newBank, newUnit, newUser, setup, SUPER } from './helpers';

beforeAll(setup);

/** A region → area → branch, with a director, an area manager, a branch manager and two officers. */
async function org() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const area = await newUnit(bank.adminToken, 'Area 1', region.id);
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const dir = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Sara' });
  const o1 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Dawit' });
  const o2 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Hana' });
  return { bank, units: { region, area, branch }, dir, am, bm, o1, o2 };
}
const adm = (o: any) => bearer(o.bank.adminToken);
const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const nextMonday = (weeks = 1) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7) + 7 * (weeks - 1));
  return d.toISOString().slice(0, 10);
};
const plus = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

describe('employees', () => {
  it('finds each person’s direct manager from the structure, lets the admin set it by hand, and shows profiles only to managers', async () => {
    const o = await org();
    const officer = (await api().get(`/api/v1/people/${o.o1.id}`).set(bearer(o.o1.token)).expect(200)).body.data;
    expect(officer).toMatchObject({ name: 'Officer Dawit', managerName: 'Branch Manager Sara', managerSetByHand: false });
    const bm = (await api().get(`/api/v1/people/${o.bm.id}`).set(bearer(o.bm.token)).expect(200)).body.data;
    expect(bm.managerName).toBe('Area Manager Tigist');
    // Only managers and the admin see profiles (the default): a colleague cannot.
    await api().get(`/api/v1/people/${o.o2.id}`).set(bearer(o.o1.token)).expect(404);
    expect((await api().get('/api/v1/people').set(bearer(o.o1.token)).expect(200)).body.items.map((p: any) => p.name)).toEqual(['Officer Dawit']);
    // The branch manager sees the branch; the director sees the whole region.
    expect((await api().get('/api/v1/people').set(bearer(o.bm.token)).expect(200)).body.items.map((p: any) => p.name)).toEqual([
      'Branch Manager Sara',
      'Officer Dawit',
      'Officer Hana',
    ]);
    expect((await api().get('/api/v1/people').set(bearer(o.dir.token)).expect(200)).body.items).toHaveLength(5);
    // The admin sets details and a manager by hand; no circles.
    await api().patch(`/api/v1/people/${o.o1.id}`).set(adm(o)).send({ employeeNo: 'AW-1001', startDate: '2020-03-01', managerId: o.am.id }).expect(200);
    await api().patch(`/api/v1/people/${o.am.id}`).set(adm(o)).send({ managerId: o.o1.id }).expect(422);
    expect((await api().get(`/api/v1/people/${o.o1.id}`).set(bearer(o.o1.token)).expect(200)).body.data).toMatchObject({
      managerName: 'Area Manager Tigist',
      managerSetByHand: true,
      employeeNo: 'AW-1001',
    });
    await api().patch(`/api/v1/people/${o.o2.id}`).set(adm(o)).send({ employeeNo: 'aw-1001' }).expect(422);
    // A person edits their own phone and emergency contact, but not their manager or number.
    await api()
      .patch(`/api/v1/people/${o.o1.id}`)
      .set(bearer(o.o1.token))
      .send({ emergencyName: 'Mother', emergencyPhone: '0911000000', employeeNo: 'X' })
      .expect(200);
    expect((await api().get(`/api/v1/people/${o.o1.id}`).set(bearer(o.o1.token)).expect(200)).body.data).toMatchObject({
      emergencyName: 'Mother',
      employeeNo: 'AW-1001',
    });
    await api().patch(`/api/v1/people/${o.o2.id}`).set(bearer(o.o1.token)).send({ workPhone: '1' }).expect(403);
    // The Super Admin lets everyone see profiles for this organisation.
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    await api().put(`/api/v1/platform/banks/${o.bank.bankId}/people-settings`).set(bearer(sa)).send({ profileVisibility: 'everyone' }).expect(200);
    const seen = (await api().get(`/api/v1/people/${o.o2.id}`).set(bearer(o.o1.token)).expect(200)).body.data;
    expect(seen.name).toBe('Officer Hana');
    expect(seen.emergencyPhone).toBeUndefined(); // contact details stay with the person, managers and HR
  });
});

describe('leave', () => {
  it('goes to the direct manager, counts working days and balances, and refuses overlaps and too many days', async () => {
    const o = await org();
    await api().patch(`/api/v1/people/${o.o1.id}`).set(adm(o)).send({ startDate: '2021-01-10' }).expect(200);
    const mine = (await api().get('/api/v1/people/leave/mine').set(bearer(o.o1.token)).expect(200)).body.data;
    expect(mine.manager.name).toBe('Branch Manager Sara');
    const annual = mine.balances.find((b: any) => b.name === 'Annual leave');
    // 16 days + 1 for every 2 further years of service (5+ years → +2).
    expect(annual.entitled).toBeGreaterThanOrEqual(18);
    expect(mine.balances.find((b: any) => b.name === 'Sick leave').entitled).toBeNull();
    const mon = nextMonday();
    const r = (
      await api()
        .post('/api/v1/people/leave')
        .set(bearer(o.o1.token))
        .send({ typeId: annual.typeId, startDate: mon, endDate: plus(mon, 6), reason: 'Family visit' })
        .expect(201)
    ).body.data;
    expect(r).toMatchObject({ days: 5, status: 'pending', approver: 'Branch Manager Sara' }); // Mon–Sun = 5 working days
    await api()
      .post('/api/v1/people/leave')
      .set(bearer(o.o1.token))
      .send({ typeId: annual.typeId, startDate: plus(mon, 2), endDate: plus(mon, 3) })
      .expect(409);
    await api()
      .post('/api/v1/people/leave')
      .set(bearer(o.o1.token))
      .send({ typeId: annual.typeId, startDate: nextMonday(3), endDate: plus(nextMonday(3), 60) })
      .expect(422);
    // The manager was told and decides; the area manager cannot.
    const n = (await api().get('/api/v1/notifications').set(bearer(o.bm.token)).expect(200)).body.items[0];
    expect(n.title).toBe('Officer Dawit asks for 5 days of annual leave');
    const inbox = (await api().get('/api/v1/people/leave/inbox').set(bearer(o.bm.token)).expect(200)).body.data.items;
    expect(inbox).toHaveLength(1);
    await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.am.token)).send({ approve: true }).expect(403);
    await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.bm.token)).send({ approve: true }).expect(200);
    const after = (await api().get('/api/v1/people/leave/mine').set(bearer(o.o1.token)).expect(200)).body.data;
    expect(after.requests[0].status).toBe('approved');
    expect(after.balances.find((b: any) => b.name === 'Annual leave')).toMatchObject({ used: 5, left: annual.entitled - 5 });
    // The manager sees who is away that day.
    const day = (
      await api()
        .get(`/api/v1/people/attendance/day?date=${plus(mon, 1)}`)
        .set(bearer(o.bm.token))
        .expect(200)
    ).body.data;
    expect(day.rows.find((x: any) => x.name === 'Officer Dawit')).toMatchObject({ status: 'leave', leaveType: 'Annual leave' });
  });

  it('with "manager then HR", the manager’s yes goes on to HR, who confirms', async () => {
    const o = await org();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    await api()
      .put(`/api/v1/platform/banks/${o.bank.bankId}/people-settings`)
      .set(bearer(sa))
      .send({ leaveApproval: 'manager_then_hr', hrUserId: o.dir.id })
      .expect(200);
    const types = (await api().get('/api/v1/people/leave/mine').set(bearer(o.o2.token)).expect(200)).body.data.balances;
    const marriage = types.find((t: any) => t.name === 'Marriage leave');
    const mon = nextMonday(2);
    const r = (
      await api()
        .post('/api/v1/people/leave')
        .set(bearer(o.o2.token))
        .send({ typeId: marriage.typeId, startDate: mon, endDate: plus(mon, 2) })
        .expect(201)
    ).body.data;
    await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.dir.token)).send({ approve: true }).expect(403); // HR waits for the manager
    expect((await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.bm.token)).send({ approve: true }).expect(200)).body.data.status).toBe(
      'pending_hr',
    );
    const hrInbox = (await api().get('/api/v1/people/leave/inbox').set(bearer(o.dir.token)).expect(200)).body.data;
    expect(hrInbox).toMatchObject({ isHr: true, items: [{ name: 'Officer Hana', asHr: true }] });
    expect((await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.dir.token)).send({ approve: true }).expect(200)).body.data.status).toBe(
      'approved',
    );
    await api().post(`/api/v1/people/leave/${r.id}/decide`).set(bearer(o.dir.token)).send({ approve: false }).expect(409);
    // The person can cancel approved leave before it starts.
    await api().post(`/api/v1/people/leave/${r.id}/cancel`).set(bearer(o.o2.token)).expect(200);
  });
});

describe('attendance', () => {
  it('records check-in on the phone, checks the office location, and lets the supervisor mark the rest', async () => {
    const o = await org();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    // At the office only; everyone is "late" after 00:00 so the test does not depend on the clock.
    await api()
      .put(`/api/v1/platform/banks/${o.bank.bankId}/people-settings`)
      .set(bearer(sa))
      .send({ attendanceMethods: ['phone_location', 'supervisor'], workStart: '00:00', lateAfterMinutes: 0, workDays: [1, 2, 3, 4, 5, 6, 7] })
      .expect(200);
    await api().put(`/api/v1/people/units/${o.units.branch.id}/location`).set(bearer(o.o1.token)).send({ latitude: 7.05, longitude: 38.47 }).expect(403);
    await api().put(`/api/v1/people/units/${o.units.branch.id}/location`).set(bearer(o.bm.token)).send({ latitude: 7.05, longitude: 38.47 }).expect(200);
    // 3 km away: refused (unless field work).
    const far = await api()
      .post('/api/v1/people/attendance/check-in')
      .set(bearer(o.o1.token))
      .send({ latitude: 7.077, longitude: 38.47, accuracy: 20 })
      .expect(422);
    expect(far.body.error.message).toMatch(/3\.0 km from Hawassa Branch/);
    const ok = (
      await api().post('/api/v1/people/attendance/check-in').set(bearer(o.o1.token)).send({ latitude: 7.0505, longitude: 38.4702, accuracy: 15 }).expect(200)
    ).body.data;
    expect(ok).toMatchObject({ atOffice: true, status: 'late' });
    expect(ok.distanceM).toBeLessThan(100);
    await api().post('/api/v1/people/attendance/check-in').set(bearer(o.o1.token)).send({ latitude: 7.05, longitude: 38.47 }).expect(409);
    await api().post('/api/v1/people/attendance/check-out').set(bearer(o.o1.token)).expect(200);
    // The location itself is not stored.
    const rec = await withCtx(systemCtx, (trx) => trx('attendance').where('user_id', o.o1.id).first());
    expect(Object.keys(rec)).not.toContain('latitude');
    // The branch manager's day view, and marking Hana absent; an officer cannot mark.
    await api().put('/api/v1/people/attendance/mark').set(bearer(o.o1.token)).send({ userId: o.o2.id, date: today(), status: 'present' }).expect(404);
    await api()
      .put('/api/v1/people/attendance/mark')
      .set(bearer(o.bm.token))
      .send({ userId: o.o2.id, date: today(), status: 'absent', note: 'No call' })
      .expect(200);
    const d = (await api().get('/api/v1/people/attendance/day').set(bearer(o.bm.token)).expect(200)).body.data;
    expect(d.summary).toMatchObject({ total: 2, late: 1, absent: 1 });
    // The month: per person, and as an Excel link.
    const m = (
      await api()
        .get(`/api/v1/people/attendance/month?month=${today().slice(0, 7)}`)
        .set(bearer(o.bm.token))
        .expect(200)
    ).body.data;
    expect(m.rows.find((r: any) => r.name === 'Officer Dawit').late).toBe(1);
    const link = (
      await api()
        .post('/api/v1/people/attendance/timesheet-link')
        .set(bearer(o.bm.token))
        .send({ month: today().slice(0, 7) })
        .expect(200)
    ).body.data.url;
    const x = await api().get(link).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
  });

  it('imports a fingerprint machine’s CSV by employee number', async () => {
    const o = await org();
    await api()
      .put('/api/v1/people/settings')
      .set(adm(o))
      .send({ attendanceMethods: ['device_import'], workStart: '08:30', lateAfterMinutes: 15 })
      .expect(200);
    await api().patch(`/api/v1/people/${o.o1.id}`).set(adm(o)).send({ employeeNo: 'AW-1' }).expect(200);
    await api().patch(`/api/v1/people/${o.o2.id}`).set(adm(o)).send({ employeeNo: 'AW-2' }).expect(200);
    await api().post('/api/v1/people/attendance/check-in').set(bearer(o.o1.token)).send({}).expect(403);
    const csv = 'Employee No,Date,In,Out\nAW-1,15/12/2026,08:20,17:35\nAW-2,2026-12-15,09:10,17:30\nAW-9,15/12/2026,08:00,17:00\n';
    await api().post('/api/v1/people/attendance/import').set(bearer(o.bm.token)).send({ csv }).expect(403);
    const r = (await api().post('/api/v1/people/attendance/import').set(adm(o)).send({ csv }).expect(200)).body.data;
    expect(r).toMatchObject({ imported: 2, problems: ['Line 4: no person with employee number AW-9'] });
    const d = (await api().get('/api/v1/people/attendance/day?date=2026-12-15').set(bearer(o.bm.token)).expect(200)).body.data;
    expect(Object.fromEntries(d.rows.map((x: any) => [x.name, x.status]))).toEqual({ 'Officer Dawit': 'present', 'Officer Hana': 'late' });
  });
});

describe('upgrading an existing database', () => {
  it('adds the new modules and the Reception position to organisations that already exist', async () => {
    const o = await org();
    await withCtx(systemCtx, async (trx) => {
      await trx('bank_modules').where({ bank_id: o.bank.bankId }).whereIn('module_key', ['people', 'visitors']).del();
      await trx('role_labels').where({ bank_id: o.bank.bankId, role_key: 'reception' }).del();
    });
    const { db } = await import('../src/db/knex');
    const m = await import('../src/db/migrations/0017_repair');
    await db.transaction((trx) => m.up(trx as any));
    const rows = await withCtx(systemCtx, (trx) =>
      trx('bank_modules').where({ bank_id: o.bank.bankId, enabled: true }).whereIn('module_key', ['people', 'visitors']),
    );
    expect(rows).toHaveLength(2);
    const label = await withCtx(systemCtx, (trx) => trx('role_labels').where({ bank_id: o.bank.bankId, role_key: 'reception' }).first());
    expect(label.label).toBe('Reception');
  });
});
