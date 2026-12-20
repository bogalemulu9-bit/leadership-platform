import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const area = await newUnit(bank.adminToken, 'Area 1');
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const branch2 = await newUnit(bank.adminToken, 'Dilla Branch', area.id);
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bm2 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch2.id, fullName: 'Branch Manager Kebede' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  return { bank, area, branch, branch2, am, bm, bm2, bo };
}
const cat = async (token: string, name: string) =>
  (await api().get('/api/v1/assets/categories').set(bearer(token)).expect(200)).body.items.find((c: any) => c.name === name).id;

describe('assets', () => {
  it('keeps an office register: add, give to a person, service, move; who sees what', async () => {
    const { bank, branch, branch2, am, bm, bm2, bo } = await structure();
    const gen = await cat(bm.token, 'Generators and power');
    const pc = await cat(bm.token, 'Computers and printers');

    // The branch manager adds items to the branch; numbers are given when left empty; next service follows the category.
    const a = (
      await api()
        .post('/api/v1/assets')
        .set(bearer(bm.token))
        .send({
          name: 'Standby generator 20 kVA',
          categoryId: gen,
          serialNo: 'PK-2231',
          purchaseDate: '2026-01-10',
          purchaseCost: 450000,
          warrantyUntil: '2099-01-01',
        })
        .expect(201)
    ).body.data;
    expect(a.tag).toBe('A-00001');
    const laptop = (await api().post('/api/v1/assets').set(bearer(bm.token)).send({ name: 'Laptop HP 840', categoryId: pc }).expect(201)).body.data;
    expect(laptop.tag).toBe('A-00002');
    await api().post('/api/v1/assets').set(bearer(bm.token)).send({ name: 'Other', categoryId: pc, tag: 'a-00001' }).expect(409);
    // An officer cannot add; another branch cannot add to Hawassa.
    await api().post('/api/v1/assets').set(bearer(bo.token)).send({ name: 'Chair', categoryId: pc }).expect(403);
    await api().post('/api/v1/assets').set(bearer(bm2.token)).send({ name: 'Chair', categoryId: pc, unitId: branch.id }).expect(403);
    let d = (await api().get(`/api/v1/assets/${a.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ nextServiceOn: '2026-04-10', underWarranty: true, status: 'in_use', can: { manage: true } });

    // Give the laptop to the officer: they are told and see it under My items.
    await api().post(`/api/v1/assets/${laptop.id}/actions`).set(bearer(bm.token)).send({ action: 'assign', holderId: bo.id }).expect(200);
    const titles = (await api().get('/api/v1/notifications').set(bearer(bo.token)).expect(200)).body.items.map((n: any) => n.title);
    expect(titles).toContain('Given to you: Laptop HP 840');
    const mine = (await api().get('/api/v1/assets?box=mine').set(bearer(bo.token)).expect(200)).body.data.items;
    expect(mine.map((x: any) => x.tag)).toEqual(['A-00002']);
    await api().post(`/api/v1/assets/${laptop.id}/actions`).set(bearer(bo.token)).send({ action: 'move', unitId: branch2.id }).expect(403);

    // Service overdue shows on Today for the head; a service done moves the next date on by the category's months.
    let today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.assets.serviceDue.map((x: any) => x.tag)).toEqual(['A-00001']);
    await api()
      .post(`/api/v1/assets/${a.id}/actions`)
      .set(bearer(bm.token))
      .send({ action: 'service', on: '2026-12-01', cost: 3500, note: 'Oil and filter' })
      .expect(200);
    d = (await api().get(`/api/v1/assets/${a.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d.nextServiceOn).toBe('2027-03-01');
    expect(d.history[0]).toMatchObject({ kind: 'service', cost: 3500, body: 'Oil and filter', by: 'Branch Manager Hiwot' });

    // The area manager sees both branches and can move the laptop; it leaves its holder.
    const reg = (await api().get('/api/v1/assets').set(bearer(am.token)).expect(200)).body.data;
    expect(reg.counts).toMatchObject({ total: 2, inUse: 2 });
    expect(reg.canAdd).toBe(true);
    await api().post(`/api/v1/assets/${laptop.id}/actions`).set(bearer(am.token)).send({ action: 'move', unitId: branch2.id }).expect(200);
    d = (await api().get(`/api/v1/assets/${laptop.id}`).set(bearer(am.token)).expect(200)).body.data;
    expect(d).toMatchObject({ office: 'Dilla Branch', holderName: null });
    expect(d.history[0]).toMatchObject({ kind: 'moved', details: { from: 'Hawassa Branch', to: 'Dilla Branch' } });
    // Now Hawassa's officer no longer sees it; Dilla's manager does.
    await api().get(`/api/v1/assets/${laptop.id}`).set(bearer(bo.token)).expect(404);
    await api().get(`/api/v1/assets/${laptop.id}`).set(bearer(bm2.token)).expect(200);
    // Search and Excel.
    const found = (await api().get('/api/v1/assets?q=pk-22').set(bearer(bank.adminToken)).expect(200)).body.data.items;
    expect(found.map((x: any) => x.tag)).toEqual(['A-00001']);
    const url = (await api().post('/api/v1/assets/export-link').set(bearer(am.token)).send({ unitId: reg.unit.id }).expect(200)).body.data.url;
    await api().get(new URL(url).pathname).expect(200);
    // Disposed items leave the list.
    await api()
      .post(`/api/v1/assets/${laptop.id}/actions`)
      .set(bearer(bm2.token))
      .send({ action: 'status', status: 'disposed', note: 'Screen broken beyond repair' })
      .expect(200);
    const after = (await api().get('/api/v1/assets').set(bearer(am.token)).expect(200)).body.data.items;
    expect(after.map((x: any) => x.tag)).toEqual(['A-00001']);
    today = (await api().get('/api/v1/today').set(bearer(bo.token)).expect(200)).body.data;
    expect(today.assets).toBeNull();
  });

  it('turns a reported fault with a cost into a repair request, and follows the approval', async () => {
    const { bank, bm, bo, am } = await structure();
    const gen = await cat(bm.token, 'Generators and power');
    const a = (await api().post('/api/v1/assets').set(bearer(bm.token)).send({ name: 'Generator', categoryId: gen, purchaseCost: 300000 }).expect(201)).body
      .data;

    // The officer reports it is not working, with an estimate: a Repair request goes to the branch manager.
    const f = (
      await api()
        .post(`/api/v1/assets/${a.id}/fault`)
        .set(bearer(bo.token))
        .send({ problem: 'Does not start; starter motor', cost: 12000, notWorking: true })
        .expect(201)
    ).body.data;
    expect(f.approvalId).toBeTruthy();
    const r = (await api().get(`/api/v1/approvals/${f.approvalId}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(r).toMatchObject({ typeName: 'Repair request', amount: 12000, source: { type: 'asset_repair' } });
    expect(r.notes[0]).toMatchObject({ text: `Generator · ${a.tag}`, sub: expect.stringContaining('bought for 300,000 ETB') });
    let today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.assets.notWorking).toBe(1);

    await api().post(`/api/v1/approvals/${f.approvalId}/decide`).set(bearer(bm.token)).send({ decision: 'approve' }).expect(200);
    let d = (await api().get(`/api/v1/assets/${a.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'under_repair', condition: 'broken', can: { repaired: true } });
    expect(d.history.map((h: any) => h.kind).slice(0, 2)).toEqual(['repair_approved', 'fault']);

    await api().post(`/api/v1/assets/${a.id}/actions`).set(bearer(bm.token)).send({ action: 'repaired', cost: 11500, note: 'New starter motor' }).expect(200);
    d = (await api().get(`/api/v1/assets/${a.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'in_use', condition: 'good', can: { repaired: false } });
    today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.assets).toBeNull();

    // Without a cost, or with repair approval off, the head is simply told.
    await api()
      .put(`/api/v1/platform/banks/${bank.bankId}/assets/settings`)
      .set(bearer(bank.superToken))
      .send({ manageBy: 'admin', repairApproval: false })
      .expect(200);
    const g = (await api().post(`/api/v1/assets/${a.id}/fault`).set(bearer(bo.token)).send({ problem: 'Noisy', cost: 2000 }).expect(201)).body.data;
    expect(g.approvalId).toBeNull();
    const titles = (await api().get('/api/v1/notifications').set(bearer(bm.token)).expect(200)).body.items.map((n: any) => n.title);
    expect(titles).toContain('Problem reported: Generator');
    // With "admin only" the heads can no longer change the register.
    await api().post(`/api/v1/assets/${a.id}/actions`).set(bearer(bm.token)).send({ action: 'condition', condition: 'fair' }).expect(403);
    await api().post(`/api/v1/assets/${a.id}/actions`).set(bearer(am.token)).send({ action: 'condition', condition: 'fair' }).expect(403);
    await api().post(`/api/v1/assets/${a.id}/actions`).set(bearer(bank.adminToken)).send({ action: 'condition', condition: 'fair' }).expect(200);
    // Categories with their service interval.
    const s = (await api().get(`/api/v1/platform/banks/${bank.bankId}/assets`).set(bearer(bank.superToken)).expect(200)).body.data;
    await api()
      .put(`/api/v1/platform/banks/${bank.bankId}/assets/categories`)
      .set(bearer(bank.superToken))
      .send({ items: [...s.categories, { name: 'Money counters', serviceMonths: 2, active: true }] })
      .expect(200);
    const cats = (await api().get('/api/v1/assets/categories').set(bearer(bo.token)).expect(200)).body.items;
    expect(cats.find((c: any) => c.name === 'Money counters')).toMatchObject({ serviceMonths: 2 });
  });
});
