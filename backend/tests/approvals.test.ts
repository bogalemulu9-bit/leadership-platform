import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const area = await newUnit(bank.adminToken, 'Area 1', region.id);
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const dir = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  return { bank, dir, am, bm, bo };
}

const typeId = async (token: string, name: string) =>
  (await api().get('/api/v1/approvals/types').set(bearer(token)).expect(200)).body.items.find((t: any) => t.name === name).id;
const titles = async (token: string) => (await api().get('/api/v1/notifications').set(bearer(token)).expect(200)).body.items.map((n: any) => n.title);

describe('approvals', () => {
  it('sends a request up the structure; a large amount needs the manager above too', async () => {
    const { bm, am, dir, bo, bank } = await structure();
    const purchase = await typeId(bm.token, 'Purchase request');

    // Small amount: only the direct manager. Large: the manager above as well.
    let who = (await api().get(`/api/v1/approvals/preview?typeId=${purchase}&amount=20000`).set(bearer(bm.token)).expect(200)).body.items;
    expect(who.map((p: any) => p.name)).toEqual(['Area Manager Tigist']);
    who = (await api().get(`/api/v1/approvals/preview?typeId=${purchase}&amount=80000`).set(bearer(bm.token)).expect(200)).body.items;
    expect(who.map((p: any) => p.name)).toEqual(['Area Manager Tigist', 'Director Abebe']);

    await api().post('/api/v1/approvals').set(bearer(bm.token)).send({ typeId: purchase, title: 'New generator' }).expect(422);
    const r = (
      await api()
        .post('/api/v1/approvals')
        .set(bearer(bm.token))
        .send({ typeId: purchase, title: 'New generator', amount: 80000, details: 'The old one failed twice.' })
        .expect(201)
    ).body.data;
    expect(await titles(am.token)).toContain('Approval needed: New generator');

    // Not the director's turn yet; others cannot see it.
    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(dir.token)).send({ decision: 'approve' }).expect(409);
    await api().get(`/api/v1/approvals/${r.id}`).set(bearer(bo.token)).expect(404);
    let todo = (await api().get('/api/v1/approvals?box=todo').set(bearer(am.token)).expect(200)).body.items;
    expect(todo[0]).toMatchObject({ title: 'New generator', myTurn: true, amount: 80000, steps: { done: 0, total: 2 } });
    const today = (await api().get('/api/v1/today').set(bearer(am.token)).expect(200)).body.data;
    expect(today.approvals.count).toBe(1);

    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(am.token)).send({ decision: 'approve' }).expect(200);
    expect(await titles(bm.token)).toContain('Area Manager Tigist approved: New generator');
    expect(await titles(dir.token)).toContain('Approval needed: New generator');
    todo = (await api().get('/api/v1/approvals?box=todo').set(bearer(am.token)).expect(200)).body.items;
    expect(todo).toHaveLength(0);
    const done = (await api().get('/api/v1/approvals?box=done').set(bearer(am.token)).expect(200)).body.items;
    expect(done[0].id).toBe(r.id);

    // A comment is needed to reject or send back.
    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(dir.token)).send({ decision: 'reject' }).expect(422);
    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(dir.token)).send({ decision: 'approve', comment: 'Go ahead' }).expect(200);
    const d = (await api().get(`/api/v1/approvals/${r.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'approved', steps: { done: 2, total: 2 }, can: { decide: false, cancel: false } });
    expect(d.stepList.map((s: any) => [s.approverName, s.status, s.comment])).toEqual([
      ['Area Manager Tigist', 'approved', null],
      ['Director Abebe', 'approved', 'Go ahead'],
    ]);
    expect(await titles(bm.token)).toContain('Approved: New generator');

    // The admin sees every request; others do not get the all box. Comments stay out of the audit log.
    const all = (await api().get('/api/v1/approvals?box=all').set(bearer(bank.adminToken)).expect(200)).body.items;
    expect(all.map((x: any) => x.id)).toContain(r.id);
    await api().get('/api/v1/approvals?box=all').set(bearer(bm.token)).expect(403);
    const log = (await api().get('/api/v1/admin/audit-log').set(bearer(bank.adminToken)).expect(200)).body;
    expect(JSON.stringify(log)).toContain('approval_requests');
    expect(JSON.stringify(log)).not.toContain('Go ahead');
  });

  it('sends a request back for changes, takes it again, keeps the history; files are seen only by those involved', async () => {
    const { bm, am, bo, bank } = await structure();
    const expense = await typeId(bo.token, 'Expense claim');
    const up = await api()
      .post('/api/v1/files?private=true')
      .set(bearer(bo.token))
      .attach('file', Buffer.from('%PDF-1.4 receipt'), { filename: 'receipt.pdf', contentType: 'application/pdf' })
      .expect(201);
    const r = (
      await api()
        .post('/api/v1/approvals')
        .set(bearer(bo.token))
        .send({ typeId: expense, title: 'Taxi to Dilla', amount: 1500, fileIds: [up.body.data.id] })
        .expect(201)
    ).body.data;
    expect(r.approvers).toEqual([bm.id]);

    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(bm.token)).send({ decision: 'return', comment: 'Add the second receipt' }).expect(200);
    expect(await titles(bo.token)).toContain('Sent back by Branch Manager Hiwot: Taxi to Dilla');
    let d = (await api().get(`/api/v1/approvals/${r.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'returned', can: { edit: true, cancel: true } });

    // The approver can open the file; someone else cannot.
    const link = (await api().get(`/api/v1/approvals/${r.id}/files/${d.files[0].id}/link`).set(bearer(bm.token)).expect(200)).body.data.url;
    const file = await api().get(new URL(link, 'http://x').pathname).expect(200);
    expect(file.body.toString()).toContain('receipt');
    await api().get(`/api/v1/approvals/${r.id}/files/${d.files[0].id}/link`).set(bearer(am.token)).expect(404);

    await api().post(`/api/v1/approvals/${r.id}/resubmit`).set(bearer(bo.token)).send({ amount: 1800 }).expect(200);
    d = (await api().get(`/api/v1/approvals/${r.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'pending', amount: 1800, round: 2, can: { decide: true } });
    expect(d.history[0].steps[0]).toMatchObject({ status: 'returned', comment: 'Add the second receipt' });

    // The admin gives it to someone else (the manager is on leave); then the officer cancels it.
    await api().post(`/api/v1/approvals/${r.id}/reassign`).set(bearer(bm.token)).send({ approverId: am.id }).expect(403);
    await api().post(`/api/v1/approvals/${r.id}/reassign`).set(bearer(bank.adminToken)).send({ approverId: am.id }).expect(200);
    expect(await titles(am.token)).toContain('Approval needed: Taxi to Dilla');
    await api().post(`/api/v1/approvals/${r.id}/cancel`).set(bearer(bo.token)).expect(200);
    expect(await titles(am.token)).toContain('Cancelled: Taxi to Dilla');
    await api().post(`/api/v1/approvals/${r.id}/decide`).set(bearer(am.token)).send({ decision: 'approve' }).expect(409);
  });

  it('lets the Super Admin set request types and their steps per organisation', async () => {
    const { bank, bm, dir, bo } = await structure();
    const base = `/api/v1/platform/banks/${bank.bankId}/approvals`;
    const s = (await api().get(base).set(bearer(bank.superToken)).expect(200)).body.data;
    expect(s.types.map((t: any) => t.name)).toEqual(expect.arrayContaining(['General request', 'Purchase request', 'Expense claim']));
    // A type that goes straight to the regional director, whoever sends it.
    await api()
      .post(`${base}/types`)
      .set(bearer(bank.superToken))
      .send({ name: 'Loan exception', steps: [{ rule: 'role' }] })
      .expect(422);
    const t = (
      await api()
        .post(`${base}/types`)
        .set(bearer(bank.superToken))
        .send({ name: 'Loan exception', steps: [{ rule: 'manager' }, { rule: 'role', roleKey: 'regional_director' }] })
        .expect(201)
    ).body.data;
    const who = (await api().get(`/api/v1/approvals/preview?typeId=${t.id}`).set(bearer(bo.token)).expect(200)).body.items;
    expect(who.map((p: any) => p.name)).toEqual(['Branch Manager Hiwot', 'Director Abebe']);
    // The director's own request skips himself and goes to the admin when no one else is left.
    const own = (await api().get(`/api/v1/approvals/preview?typeId=${t.id}`).set(bearer(dir.token)).expect(200)).body.items;
    expect(own).toHaveLength(1);
    // Switched off: no longer offered. The organisation admin can manage types as well; others cannot.
    await api().patch(`${base}/types/${t.id}`).set(bearer(bank.superToken)).send({ active: false }).expect(200);
    const offered = (await api().get('/api/v1/approvals/types').set(bearer(bm.token)).expect(200)).body.items.map((x: any) => x.name);
    expect(offered).not.toContain('Loan exception');
    await api().get('/api/v1/approvals/setup').set(bearer(bank.adminToken)).expect(200);
    await api().get('/api/v1/approvals/setup').set(bearer(bm.token)).expect(403);
  });
});
