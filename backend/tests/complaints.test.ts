import { beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { escalateOverdue } from '../src/modules/complaints/complaints.model';
import { SUPER, api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const area = await newUnit(bank.adminToken, 'Area 1');
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  const bo2 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Sara' });
  return { bank, area, branch, am, bm, bo, bo2 };
}
const cat = async (token: string, kind: string, name: string) =>
  (await api().get('/api/v1/complaints/categories').set(bearer(token)).expect(200)).body.items.find((c: any) => c.kind === kind && c.name === name).id;
const titles = async (token: string) => (await api().get('/api/v1/notifications').set(bearer(token)).expect(200)).body.items.map((n: any) => n.title);

describe('complaints and incidents', () => {
  it('records a complaint, gives it to the branch head with a deadline, resolves and closes it', async () => {
    const { bm, bo, bo2, am } = await structure();
    const slow = await cat(bo.token, 'complaint', 'Long waiting or slow service');
    const c = (
      await api()
        .post('/api/v1/complaints')
        .set(bearer(bo.token))
        .send({
          kind: 'complaint',
          categoryId: slow,
          title: 'Waited 2 hours for a transfer',
          customerName: 'Almaz Tesfaye',
          customerPhone: '0911 234 567',
          channel: 'in_person',
        })
        .expect(201)
    ).body.data;
    expect(c.number).toMatch(/^C-\d{4}-0001$/);
    expect(c.assignedTo).toBe(bm.id);
    expect(await titles(bm.token)).toContain(`Complaint ${c.number}: Waited 2 hours for a transfer`);
    const c2 = (await api().post('/api/v1/complaints').set(bearer(bo.token)).send({ kind: 'complaint', categoryId: slow, title: 'Second' }).expect(201)).body
      .data;
    expect(c2.number).toMatch(/-0002$/);
    await api()
      .post('/api/v1/complaints')
      .set(bearer(bo.token))
      .send({ kind: 'complaint', categoryId: slow, title: 'Bad phone', customerPhone: '12' })
      .expect(422);

    // The head sees it on Today; office staff see the case of their office (not confidential), without the customer's phone.
    const today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.cases).toMatchObject({ count: 2, overdue: 0 });
    const staff = (await api().get(`/api/v1/complaints/${c.id}`).set(bearer(bo2.token)).expect(200)).body.data;
    expect(staff).toMatchObject({ customerPhone: null, can: { handle: false } });
    const own = (await api().get(`/api/v1/complaints/${c.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(own.customerPhone).toBe('+251911234567');
    await api().post(`/api/v1/complaints/${c.id}/actions`).set(bearer(bo2.token)).send({ action: 'resolve', resolution: 'Done by staff' }).expect(403);

    await api().post(`/api/v1/complaints/${c.id}/actions`).set(bearer(bm.token)).send({ action: 'status', status: 'in_progress' }).expect(200);
    await api().post(`/api/v1/complaints/${c.id}/actions`).set(bearer(bm.token)).send({ action: 'assign', userId: bo2.id }).expect(200);
    expect(await titles(bo2.token)).toContain(`Given to you: ${c.number} Waited 2 hours for a transfer`);
    await api()
      .post(`/api/v1/complaints/${c.id}/actions`)
      .set(bearer(bo2.token))
      .send({ action: 'resolve', resolution: 'Transfer completed; apologised and opened a second teller window at peak hours.' })
      .expect(200);
    expect(await titles(bo.token)).toContain(`Resolved: ${c.number}`);
    await api().post(`/api/v1/complaints/${c.id}/actions`).set(bearer(bm.token)).send({ action: 'close' }).expect(200);
    const d = (await api().get(`/api/v1/complaints/${c.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d.status).toBe('closed');
    expect(d.history.map((h: any) => h.kind)).toEqual(['closed', 'resolved', 'assigned', 'status', 'created']);

    // The area manager's report.
    const r = (await api().get('/api/v1/complaints/report').set(bearer(am.token)).expect(200)).body.data;
    expect(r.totals).toMatchObject({ complaints: 2, incidents: 0, open: 1, resolved: 1, onTime: 100 });
    expect(r.byCategory[0]).toMatchObject({ name: 'Long waiting or slow service', total: 2 });
    expect(r.byOffice[0]).toMatchObject({ name: 'Hawassa Branch', total: 2 });
    const url = (await api().post('/api/v1/complaints/export-link').set(bearer(am.token)).send({ unitId: r.unit.id, from: r.from, to: r.to }).expect(200)).body
      .data.url;
    await api().get(new URL(url).pathname).expect(200);
    await api().get('/api/v1/complaints/report').set(bearer(bo.token)).expect(403);
  });

  it('keeps confidential incidents from office staff, and escalates overdue cases to the manager above', async () => {
    const { bm, bo, bo2, am } = await structure();
    const fraud = await cat(bo.token, 'incident', 'Suspected fraud');
    const i = (
      await api().post('/api/v1/complaints').set(bearer(bo.token)).send({ kind: 'incident', categoryId: fraud, title: 'Forged ID at the counter' }).expect(201)
    ).body.data;
    expect(i.number).toMatch(/^I-/);
    await api().get(`/api/v1/complaints/${i.id}`).set(bearer(bo2.token)).expect(404);
    const head = (await api().get(`/api/v1/complaints/${i.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(head).toMatchObject({ confidential: true, severity: 'high' });
    await api().get(`/api/v1/complaints/${i.id}`).set(bearer(am.token)).expect(200);

    // Overdue: the area manager (above the branch head) is told, once.
    await withCtx(systemCtx, (trx) => trx('cases').where('id', i.id).update({ due_on: '2026-01-01' }));
    await escalateOverdue();
    await escalateOverdue();
    const t = await titles(am.token);
    expect(t.filter((x: string) => x.startsWith('Overdue:'))).toEqual([`Overdue: ${i.number}`]);
    const d = (await api().get(`/api/v1/complaints/${i.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ overdue: true });
    expect(d.escalatedAt).toBeTruthy();
  });

  it('lets the Super Admin set categories, deadlines, escalation and the customer SMS per organisation', async () => {
    const { bank, bo } = await structure();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const P = `/api/v1/platform/banks/${bank.bankId}/complaints`;
    const s = (await api().get(P).set(bearer(sa)).expect(200)).body.data;
    expect(s.settings).toMatchObject({ complaintDays: 5, incidentDays: 3, escalate: true, smsAcknowledge: false });
    await api()
      .put(`${P}/settings`)
      .set(bearer(sa))
      .send({ complaintDays: 10, incidentDays: 1, escalate: false, smsAcknowledge: true, smsTemplate: '{org}: complaint {number} received.' })
      .expect(200);
    await api()
      .put(`${P}/categories`)
      .set(bearer(sa))
      .send({
        items: [
          ...s.categories.map((c: any) =>
            c.name === 'Fees and charges'
              ? { ...c, remove: true }
              : c.name === 'ATM or card problem'
                ? { ...c, days: 2, description: 'Card kept or cash not given' }
                : c,
          ),
          { kind: 'complaint', name: 'Land file delay', description: 'Land administration', confidential: false, active: true },
        ],
      })
      .expect(200);
    const cats = (await api().get('/api/v1/complaints/categories').set(bearer(bo.token)).expect(200)).body.items;
    expect(cats.map((c: any) => c.name)).toContain('Land file delay');
    expect(cats.map((c: any) => c.name)).not.toContain('Fees and charges');
    const atm = cats.find((c: any) => c.name === 'ATM or card problem');
    expect(atm).toMatchObject({ days: 2, description: 'Card kept or cash not given' });
    // The category's own deadline wins; an SMS is queued for the customer.
    const c = (
      await api()
        .post('/api/v1/complaints')
        .set(bearer(bo.token))
        .send({ kind: 'complaint', categoryId: atm.id, title: 'Card kept', customerPhone: '0911000111' })
        .expect(201)
    ).body.data;
    const now = new Date();
    const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    expect(Math.round((Date.parse(c.dueOn) - due.getTime()) / 86400000)).toBeGreaterThanOrEqual(1);
    const job = await withCtx(systemCtx, (trx) => trx('jobs').where('kind', 'visitor.sms').orderBy('created_at', 'desc').first());
    expect(job.payload.text).toContain(`complaint ${c.number} received.`);
    await api().get('/api/v1/complaints/setup').set(bearer(bo.token)).expect(403);
  });
});
