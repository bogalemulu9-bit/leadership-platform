import { beforeAll, describe, expect, it } from 'vitest';
import { periodOf } from '../src/modules/performance/performance.model';
import { api, bearer, login, newBank, newUnit, newUser, setup, SUPER } from './helpers';

beforeAll(setup);

const thisMonth = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7);

async function org(orgType?: string) {
  const bank = orgType ? await newBank(undefined, orgType) : await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', region.id);
  const dir = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Sara' });
  const o1 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Dawit' });
  const o2 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Hana' });
  return { bank, dir, bm, o1, o2 };
}

describe('periods', () => {
  it('counts from the fiscal year start (July)', () => {
    expect(periodOf('2026-12-18', { period: 'half', fiscalStartMonth: 7 })).toMatchObject({ key: 'FY2026-H1', from: '2026-07-01', to: '2026-12-31' });
    expect(periodOf('2026-12-18', { period: 'half', fiscalStartMonth: 7 }, -1)).toMatchObject({ key: 'FY2025-H2', from: '2026-01-01', to: '2026-06-30' });
    expect(periodOf('2027-02-03', { period: 'quarter', fiscalStartMonth: 7 })).toMatchObject({ key: 'FY2026-Q3', from: '2027-01-01', to: '2027-03-31' });
    expect(periodOf('2026-05-01', { period: 'year', fiscalStartMonth: 1 })).toMatchObject({ key: 'FY2026', from: '2026-01-01', to: '2026-12-31' });
  });
});

describe('performance management', () => {
  it('lets the Super Admin set each organisation’s KPIs and each position’s KPIs with weights', async () => {
    const o = await org('government');
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const base = `/api/v1/platform/banks/${o.bank.bankId}/performance`;
    const s = (await api().get(base).set(bearer(sa)).expect(200)).body.data;
    // A government office starts with its own KPIs plus the ones the app counts.
    expect(s.kpis.map((k: any) => k.label)).toEqual(
      expect.arrayContaining(['Services delivered on time', 'Complaints resolved', 'People served', 'Attendance']),
    );
    expect(s.kpis.map((k: any) => k.label)).not.toContain('Deposits');
    expect(s.settings).toMatchObject({ period: 'half', resultsWeight: 70, entry: 'self_then_manager' });
    const own = (
      await api().post(`${base}/kpis`).set(bearer(sa)).send({ label: 'Land files closed', unit: 'count', source: 'manual', aggregate: 'sum' }).expect(201)
    ).body.data;
    const svc = s.kpis.find((k: any) => k.key === 'services_on_time');
    const pos = s.positions.find((p: any) => p.roleKey === 'branch_officer');
    await api()
      .put(`${base}/position-kpis`)
      .set(bearer(sa))
      .send({
        roleKey: 'branch_officer',
        items: [
          { kpiId: own.id, weight: 60 },
          { kpiId: svc.id, weight: 30 },
        ],
      })
      .expect(422);
    await api()
      .put(`${base}/position-kpis`)
      .set(bearer(sa))
      .send({
        roleKey: 'branch_officer',
        items: [
          { kpiId: own.id, weight: 60 },
          { kpiId: svc.id, weight: 40 },
        ],
      })
      .expect(200);
    const after = (await api().get(base).set(bearer(sa)).expect(200)).body.data;
    expect(after.positions.find((p: any) => p.roleKey === 'branch_officer').items).toHaveLength(2);
    expect(pos.name).toBeTruthy();
    // Another organisation is not affected.
    const other = await org('government');
    const os = (await api().get('/api/v1/performance/setup').set(bearer(other.bank.adminToken)).expect(200)).body.data;
    expect(os.kpis.map((k: any) => k.label)).not.toContain('Land files closed');
    // The organisation's own admin cannot open the Super Admin's route.
    await api().get(base).set(bearer(o.bank.adminToken)).expect(403);
  });

  it('runs a period: targets, results typed by the person and confirmed, scores, rating, acknowledgement and review', async () => {
    const o = await org();
    const adm = bearer(o.bank.adminToken);
    const setup0 = (await api().get('/api/v1/performance/setup').set(adm).expect(200)).body.data;
    const loans = (
      await api().post('/api/v1/performance/kpis').set(adm).send({ label: 'Loans disbursed', unit: 'ETB', source: 'manual', aggregate: 'sum' }).expect(201)
    ).body.data;
    const complaints = (
      await api()
        .post('/api/v1/performance/kpis')
        .set(adm)
        .send({ label: 'Complaints', unit: 'count', higherIsBetter: false, source: 'manual', aggregate: 'sum' })
        .expect(201)
    ).body.data;
    const att = setup0.kpis.find((k: any) => k.key === 'attendance');
    await api()
      .put('/api/v1/performance/position-kpis')
      .set(adm)
      .send({
        roleKey: 'branch_officer',
        items: [
          { kpiId: loans.id, weight: 60 },
          { kpiId: complaints.id, weight: 30 },
          { kpiId: att.id, weight: 10 },
        ],
      })
      .expect(200);
    await api().put('/api/v1/performance/settings').set(adm).send({ secondReview: true }).expect(200);

    // Before targets: nothing to score.
    let card = (await api().get(`/api/v1/performance/scorecard/${o.o1.id}`).set(bearer(o.o1.token)).expect(200)).body.data;
    expect(card.lines.map((l: any) => l.label)).toEqual(['Loans disbursed', 'Complaints', 'Attendance']);
    expect(card.kpiScore).toBeNull();
    const period = card.period.key;

    // Only the direct manager (or HR/admin) sets targets; a colleague cannot even see the scorecard.
    await api()
      .put('/api/v1/performance/targets')
      .set(bearer(o.o2.token))
      .send({ userId: o.o1.id, period, items: [{ kpiId: loans.id, target: 1 }] })
      .expect(403);
    await api().get(`/api/v1/performance/scorecard/${o.o1.id}`).set(bearer(o.o2.token)).expect(404);
    await api()
      .put('/api/v1/performance/targets')
      .set(bearer(o.bm.token))
      .send({
        userId: o.o1.id,
        period,
        items: [
          { kpiId: loans.id, target: 1000000 },
          { kpiId: complaints.id, target: 4 },
        ],
      })
      .expect(200);

    // The officer types this month's results; they wait for the manager.
    const m = thisMonth();
    await api().put('/api/v1/performance/results').set(bearer(o.o1.token)).send({ userId: o.o1.id, kpiId: loans.id, month: m, value: 900000 }).expect(200);
    await api().put('/api/v1/performance/results').set(bearer(o.o1.token)).send({ userId: o.o1.id, kpiId: complaints.id, month: m, value: 5 }).expect(200);
    await api().put('/api/v1/performance/results').set(bearer(o.o1.token)).send({ userId: o.o1.id, kpiId: att.id, month: m, value: 100 }).expect(422); // counted by the app
    card = (await api().get(`/api/v1/performance/scorecard/${o.o1.id}`).set(bearer(o.bm.token)).expect(200)).body.data;
    expect(card.lines.map((l: any) => l.pending)).toEqual([1, 1, 0]);
    expect(card.kpiScore).toBeNull(); // not confirmed yet
    const n = (await api().get('/api/v1/notifications').set(bearer(o.bm.token)).expect(200)).body.items[0];
    expect(n.title).toBe('Officer Dawit entered results to confirm');
    await api()
      .post('/api/v1/performance/results/confirm')
      .set(bearer(o.bm.token))
      .send({
        userId: o.o1.id,
        accept: true,
        items: [
          { kpiId: loans.id, month: m },
          { kpiId: complaints.id, month: m },
        ],
      })
      .expect(200);
    card = (await api().get(`/api/v1/performance/scorecard/${o.o1.id}`).set(bearer(o.o1.token)).expect(200)).body.data;
    // Loans 90% of target (weight 60); complaints 5 against 4, lower is better: 80% (weight 30). Attendance has no target.
    expect(card.lines.map((l: any) => l.achievement)).toEqual([90, 80, null]);
    expect(card.kpiScore).toBeCloseTo(86.7, 1);
    await api().put('/api/v1/performance/results').set(bearer(o.o1.token)).send({ userId: o.o1.id, kpiId: loans.id, month: m, value: 1 }).expect(409);

    // Self-review, then the manager rates the behaviours: 70% results, 30% behaviour.
    await api()
      .post('/api/v1/performance/evaluations/self')
      .set(bearer(o.o1.token))
      .send({ period, comment: 'Good half; complaints were high in December.' })
      .expect(200);
    await api()
      .post('/api/v1/performance/evaluations/rate')
      .set(bearer(o.bm.token))
      .send({ userId: o.o1.id, period, behaviours: { Teamwork: 4 } })
      .expect(422);
    const beh = Object.fromEntries(card.settings.behaviours.map((b: string) => [b, 4]));
    await api().post('/api/v1/performance/evaluations/rate').set(bearer(o.o2.token)).send({ userId: o.o1.id, period, behaviours: beh }).expect(404);
    const r = (
      await api()
        .post('/api/v1/performance/evaluations/rate')
        .set(bearer(o.bm.token))
        .send({ userId: o.o1.id, period, behaviours: beh, comment: 'Reduce complaints.' })
        .expect(200)
    ).body.data;
    expect(r.behaviourScore).toBe(80);
    expect(r.total).toBeCloseTo(86.7 * 0.7 + 80 * 0.3, 0);
    expect(r.band).toBe('Very good');
    // The person sees it and acknowledges; the second-level reviewer (the director) is told and reviews.
    await api().post('/api/v1/performance/evaluations/acknowledge').set(bearer(o.o1.token)).send({ period, comment: 'Agreed.' }).expect(200);
    const dn = (await api().get('/api/v1/notifications').set(bearer(o.dir.token)).expect(200)).body.items[0];
    expect(dn.title).toBe('Evaluation to review: Officer Dawit');
    await api().post('/api/v1/performance/evaluations/review').set(bearer(o.bm.token)).send({ userId: o.o1.id, period }).expect(403);
    await api().post('/api/v1/performance/evaluations/review').set(bearer(o.dir.token)).send({ userId: o.o1.id, period, comment: 'Fine.' }).expect(200);
    // The manager can no longer change the rating.
    await api().post('/api/v1/performance/evaluations/rate').set(bearer(o.bm.token)).send({ userId: o.o1.id, period, behaviours: beh }).expect(403);

    // The team view ranks people; Excel download.
    const t = (await api().get('/api/v1/performance/team').set(bearer(o.bm.token)).expect(200)).body.data;
    expect(t.rows[0]).toMatchObject({ name: 'Officer Dawit', band: 'Very good', status: 'reviewed' });
    expect(t.rows.find((x: any) => x.name === 'Officer Hana')).toMatchObject({ kpiScore: null, targetsMissing: 3 });
    const link = (await api().post('/api/v1/performance/team-link').set(bearer(o.bm.token)).send({ period }).expect(200)).body.data.url;
    expect((await api().get(link).expect(200)).headers['content-type']).toContain('spreadsheetml');
    // The audit log says a rating was given, never the score or comments.
    const log = (await api().get('/api/v1/admin/audit-log').set(adm).expect(200)).body.items;
    expect(log.some((l: any) => l.action === 'rate')).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Reduce complaints|Very good/);
  });

  it('counts app KPIs (people served) and the branch data, and lets the manager enter results directly when the organisation chooses', async () => {
    const o = await org();
    const adm = bearer(o.bank.adminToken);
    await api().put('/api/v1/performance/settings').set(adm).send({ entry: 'manager_only', resultsWeight: 100 }).expect(200);
    const s = (await api().get('/api/v1/performance/setup').set(adm).expect(200)).body.data;
    const served = s.kpis.find((k: any) => k.key === 'people_served');
    const work = (await api().post('/api/v1/performance/kpis').set(adm).send({ label: 'Reports submitted', unit: 'count', aggregate: 'sum' }).expect(201)).body
      .data;
    await api()
      .put('/api/v1/performance/position-kpis')
      .set(adm)
      .send({
        roleKey: 'branch_manager',
        items: [
          { kpiId: served.id, weight: 50 },
          { kpiId: work.id, weight: 50 },
        ],
      })
      .expect(200);
    // A visitor served by the branch manager today.
    const gate = await newUser(o.bank.adminToken, {
      roleKey: 'reception',
      orgUnitId: (await api().get(`/api/v1/people/${o.bm.id}`).set(adm)).body.data.unitId,
      fullName: 'Guard',
    });
    const v = (
      await api().post('/api/v1/visitors').set(bearer(gate.token)).send({ name: 'Visitor A', phone: '0911000001', hostId: o.bm.id, told: true }).expect(201)
    ).body.data;
    await api().post(`/api/v1/visitors/${v.id}/accept`).set(bearer(o.bm.token)).expect(200);
    await api().post(`/api/v1/visitors/${v.id}/done`).set(bearer(o.bm.token)).send({}).expect(200);
    const card0 = (await api().get(`/api/v1/performance/scorecard/${o.bm.id}`).set(bearer(o.bm.token)).expect(200)).body.data;
    // The branch manager cannot type their own results here; the director (their manager) enters them, confirmed at once.
    await api().put('/api/v1/performance/results').set(bearer(o.bm.token)).send({ userId: o.bm.id, kpiId: work.id, month: thisMonth(), value: 3 }).expect(403);
    await api().put('/api/v1/performance/results').set(bearer(o.dir.token)).send({ userId: o.bm.id, kpiId: work.id, month: thisMonth(), value: 3 }).expect(200);
    await api()
      .put('/api/v1/performance/targets')
      .set(bearer(o.dir.token))
      .send({
        userId: o.bm.id,
        period: card0.period.key,
        items: [
          { kpiId: served.id, target: 2 },
          { kpiId: work.id, target: 3 },
        ],
      })
      .expect(200);
    const card = (await api().get(`/api/v1/performance/scorecard/${o.bm.id}`).set(bearer(o.bm.token)).expect(200)).body.data;
    expect(card.lines.map((l: any) => [l.label, l.actual, l.achievement])).toEqual([
      ['People served', 1, 50],
      ['Reports submitted', 3, 100],
    ]);
    expect(card.kpiScore).toBe(75);
    // With 100% results, no behaviour rating is needed.
    const r = (await api().post('/api/v1/performance/evaluations/rate').set(bearer(o.dir.token)).send({ userId: o.bm.id, period: card.period.key }).expect(200))
      .body.data;
    expect(r).toMatchObject({ total: 75, band: 'Good', behaviourScore: null });
    // The bank's branch KPIs stay out of the branch dashboard's list only if they are app KPIs: the dashboard still shows deposits etc.
    const dash = await api().get('/api/v1/branch-settings').set(adm).expect(200);
    expect(dash.body.data.kpis.map((k: any) => k.key)).not.toContain('people_served');
  });
});
