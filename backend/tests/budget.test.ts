import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const area = await newUnit(bank.adminToken, 'Area 1', region.id);
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const branch2 = await newUnit(bank.adminToken, 'Dilla Branch', area.id);
  const dir = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bm2 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch2.id, fullName: 'Branch Manager Kebede' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  return { bank, region, area, branch, branch2, dir, am, bm, bm2, bo };
}

const cat = async (token: string, name: string) =>
  (await api().get('/api/v1/budget/categories').set(bearer(token)).expect(200)).body.items.find((c: any) => c.name === name).id;

describe('budget and expenses', () => {
  it('sets a branch budget, sends expenses through approval, and counts them once approved', async () => {
    const { bank, branch, area, region, dir, am, bm, bm2, bo } = await structure();
    const fuel = await cat(bm.token, 'Fuel and transport');
    const o = (await api().get('/api/v1/budget').set(bearer(bank.adminToken)).expect(200)).body.data;
    const year = o.year;
    expect(year).toMatch(/^FY\d{4}$/);

    // Only the admin sets budgets (the default); a head cannot.
    await api()
      .put('/api/v1/budget/lines')
      .set(bearer(am.token))
      .send({ unitId: branch.id, year, items: [{ categoryId: fuel, amount: 10000 }] })
      .expect(403);
    await api()
      .put('/api/v1/budget/lines')
      .set(bearer(bank.adminToken))
      .send({ unitId: branch.id, year, items: [{ categoryId: fuel, amount: 10000 }] })
      .expect(200);

    // The officer records 8,500 ETB of fuel; it goes to the branch manager, who sees the budget beside it.
    const e = (
      await api()
        .post('/api/v1/budget/expenses')
        .set(bearer(bo.token))
        .send({ amount: 8500, categoryId: fuel, description: 'Fuel for the market day car', vendor: 'Total Hawassa' })
        .expect(201)
    ).body.data;
    expect(e).toMatchObject({ status: 'pending' });
    const r = (await api().get(`/api/v1/approvals/${e.approvalId}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(r).toMatchObject({ typeName: 'Expense claim', amount: 8500, can: { decide: true }, source: { type: 'expense', id: e.id } });
    expect(r.notes[0]).toMatchObject({
      text: expect.stringContaining('Fuel and transport · Hawassa Branch'),
      sub: 'Budget 10,000 ETB · spent 0 ETB · left 10,000 ETB',
    });
    expect(r.notes[1]).toMatchObject({ text: 'With this expense: 85% of the budget used', warn: false });

    // Waiting expenses are shown apart from spent ones.
    let b = (await api().get(`/api/v1/budget?unitId=${branch.id}`).set(bearer(bm.token)).expect(200)).body.data;
    const line = () => b.categories.find((c: any) => c.categoryId === fuel);
    expect(line()).toMatchObject({ budget: 10000, spent: 0, pending: 8500, left: 10000 });

    await api().post(`/api/v1/approvals/${e.approvalId}/decide`).set(bearer(bm.token)).send({ decision: 'approve' }).expect(200);
    b = (await api().get(`/api/v1/budget?unitId=${branch.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(line()).toMatchObject({ budget: 10000, spent: 8500, pending: 0, left: 1500, pct: 85 });
    // 85% reached the warning level (90%)? Not yet; a second one does, and the branch head is told.
    const e2 = (
      await api().post('/api/v1/budget/expenses').set(bearer(bo.token)).send({ amount: 1000, categoryId: fuel, description: 'Fuel, second trip' }).expect(201)
    ).body.data;
    await api().post(`/api/v1/approvals/${e2.approvalId}/decide`).set(bearer(bm.token)).send({ decision: 'approve' }).expect(200);
    const titles = (await api().get('/api/v1/notifications').set(bearer(bm.token)).expect(200)).body.items.map((n: any) => n.title);
    expect(titles).toContain('Fuel and transport: 95% of the budget used');
    const today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.budgetWarnings[0]).toMatchObject({ office: 'Hawassa Branch', category: 'Fuel and transport', pct: 95 });

    // A rejected expense does not count; the officer sees their own list with the status.
    const e3 = (await api().post('/api/v1/budget/expenses').set(bearer(bo.token)).send({ amount: 3000, categoryId: fuel, description: 'Taxi' }).expect(201))
      .body.data;
    await api().post(`/api/v1/approvals/${e3.approvalId}/decide`).set(bearer(bm.token)).send({ decision: 'reject', comment: 'Use the branch car' }).expect(200);
    const mine = (await api().get('/api/v1/budget/expenses').set(bearer(bo.token)).expect(200)).body.items;
    expect(mine.map((x: any) => x.status)).toEqual(['rejected', 'approved', 'approved']);

    // The region rolls up: the director sees the area and its branches; the other branch manager does not see Hawassa.
    const reg = (await api().get(`/api/v1/budget?unitId=${region.id}`).set(bearer(dir.token)).expect(200)).body.data;
    expect(reg.total).toMatchObject({ budget: 10000, spent: 9500 });
    expect(reg.children.map((c: any) => c.id)).toEqual([area.id]);
    await api().get(`/api/v1/budget?unitId=${branch.id}`).set(bearer(bm2.token)).expect(404);
    const officer = (await api().get('/api/v1/budget').set(bearer(bo.token)).expect(200)).body.data;
    expect(officer.canSee).toBe(false);
    await api().get('/api/v1/budget/expenses?box=office').set(bearer(bo.token)).expect(403);

    // Excel for the director.
    const url = (await api().post('/api/v1/budget/export-link').set(bearer(dir.token)).send({ year, unitId: region.id }).expect(200)).body.data.url;
    await api().get(new URL(url).pathname).expect(200);
  });

  it('lets the Super Admin record expenses without approval, let heads set budgets, and change categories', async () => {
    const { bank, branch, area, am, bm, bo } = await structure();
    const base = `/api/v1/platform/banks/${bank.bankId}/budget`;
    const s = (await api().get(base).set(bearer(bank.superToken)).expect(200)).body.data;
    expect(s.settings).toMatchObject({ approvalRequired: true, setBy: 'admin', fiscalStartMonth: 7 });
    await api()
      .put(`${base}/settings`)
      .set(bearer(bank.superToken))
      .send({ approvalRequired: false, setBy: 'admin_and_heads', fiscalStartMonth: 7, warnAt: 80 })
      .expect(200);
    await api()
      .put(`${base}/categories`)
      .set(bearer(bank.superToken))
      .send({
        items: [...s.categories.map((c: any) => ({ id: c.id, name: c.name, active: c.name !== 'Hospitality' })), { name: 'Cash transport', active: true }],
      })
      .expect(200);
    const names = (await api().get('/api/v1/budget/categories').set(bearer(bo.token)).expect(200)).body.items.map((c: any) => c.name);
    expect(names).toContain('Cash transport');
    expect(names).not.toContain('Hospitality');

    // The area manager may now set budgets for the branches under the area, not for the area itself.
    const ct = await cat(am.token, 'Cash transport');
    const year = (await api().get('/api/v1/budget').set(bearer(am.token)).expect(200)).body.data.year;
    await api()
      .put('/api/v1/budget/lines')
      .set(bearer(am.token))
      .send({ unitId: branch.id, year, items: [{ categoryId: ct, amount: 50000 }] })
      .expect(200);
    await api()
      .put('/api/v1/budget/lines')
      .set(bearer(am.token))
      .send({ unitId: area.id, year, items: [{ categoryId: ct, amount: 50000 }] })
      .expect(403);

    // Without approval an expense counts at once; the receipt is seen by the officer and the head, not by others.
    const up = await api()
      .post('/api/v1/files?private=true')
      .set(bearer(bo.token))
      .attach('file', Buffer.from('%PDF-1.4 receipt'), { filename: 'receipt.pdf', contentType: 'application/pdf' })
      .expect(201);
    const e = (
      await api()
        .post('/api/v1/budget/expenses')
        .set(bearer(bo.token))
        .send({ amount: 2000, categoryId: ct, description: 'Armed escort', fileIds: [up.body.data.id] })
        .expect(201)
    ).body.data;
    expect(e).toMatchObject({ status: 'approved', approvalId: null });
    const b = (await api().get(`/api/v1/budget?unitId=${branch.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(b.categories.find((c: any) => c.categoryId === ct)).toMatchObject({ budget: 50000, spent: 2000 });
    const link = (await api().get(`/api/v1/budget/expenses/${e.id}/receipts/${up.body.data.id}/link`).set(bearer(am.token)).expect(200)).body.data.url;
    await api().get(new URL(link).pathname).expect(200);
    const other = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: area.id, fullName: 'Other' });
    await api().get(`/api/v1/budget/expenses/${e.id}/receipts/${up.body.data.id}/link`).set(bearer(other.token)).expect(404);
    // A future date is refused.
    await api()
      .post('/api/v1/budget/expenses')
      .set(bearer(bo.token))
      .send({ amount: 10, categoryId: ct, description: 'Later', spentOn: '2099-01-01' })
      .expect(422);
  });
});
