import { beforeAll, describe, expect, it } from 'vitest';
import { SUPER, api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

// The Super Admin controls every module's content for each organisation: names and descriptions of modules,
// and add, change and remove for every list (case types, leave types, request types, categories, KPIs).
describe('Super Admin controls per organisation', () => {
  it('renames and describes a module for one organisation only', async () => {
    const a = await newBank();
    const b = await newBank();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    await api()
      .put(`/api/v1/platform/banks/${a.bankId}/modules/visitors/text`)
      .set(bearer(sa))
      .send({ label: 'Front desk', description: 'Guests at the gate and the queue' })
      .expect(200);
    await api().put(`/api/v1/platform/banks/${a.bankId}/modules/visitors/text`).set(bearer(a.adminToken)).send({ label: 'X' }).expect(403);
    const meA = (await api().get('/api/v1/me').set(bearer(a.adminToken)).expect(200)).body.data;
    expect(meA.moduleTexts.visitors).toEqual({ label: 'Front desk', description: 'Guests at the gate and the queue' });
    const meB = (await api().get('/api/v1/me').set(bearer(b.adminToken)).expect(200)).body.data;
    expect(meB.moduleTexts.visitors).toBeUndefined();
    const bank = (await api().get(`/api/v1/platform/banks/${a.bankId}`).set(bearer(sa)).expect(200)).body.data;
    expect(bank.moduleTexts.visitors.label).toBe('Front desk');
    // Empty goes back to the standard name.
    await api().put(`/api/v1/platform/banks/${a.bankId}/modules/visitors/text`).set(bearer(sa)).send({ label: '', description: '' }).expect(200);
    expect((await api().get('/api/v1/me').set(bearer(a.adminToken)).expect(200)).body.data.moduleTexts.visitors).toBeUndefined();
  });

  it('removes list items: deleted when unused, archived when used (records keep them), and the name can be used again', async () => {
    const bank = await newBank();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const unit = await newUnit(bank.adminToken, 'Branch');
    const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: unit.id, fullName: 'Manager' });
    const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: unit.id, fullName: 'Officer' });
    const P = `/api/v1/platform/banks/${bank.bankId}`;

    // Request types: an unused one is deleted; a used one is archived and its request still opens.
    let ap = (await api().get(`${P}/approvals`).set(bearer(sa)).expect(200)).body.data.types;
    const doc = ap.find((t: any) => t.name === 'Document sign-off');
    const travel = ap.find((t: any) => t.name === 'Travel request');
    await api().delete(`${P}/approvals/types/${doc.id}`).set(bearer(sa)).expect(200);
    const req = (await api().post('/api/v1/approvals').set(bearer(bo.token)).send({ typeId: travel.id, title: 'Trip to Dilla', amount: 3000 }).expect(201)).body
      .data;
    const r = (await api().delete(`${P}/approvals/types/${travel.id}`).set(bearer(sa)).expect(200)).body.data;
    expect(r).toEqual({ removed: true, kept: true });
    ap = (await api().get(`${P}/approvals`).set(bearer(sa)).expect(200)).body.data.types;
    expect(ap.map((t: any) => t.name)).not.toEqual(expect.arrayContaining(['Document sign-off']));
    expect(ap.map((t: any) => t.name)).not.toContain('Travel request');
    const old = (await api().get(`/api/v1/approvals/${req.id}`).set(bearer(bm.token)).expect(200)).body.data;
    expect(old.typeName).toBe('Travel request');
    await api().post(`${P}/approvals/types`).set(bearer(sa)).send({ name: 'Travel request', description: 'Field trips', hasAmount: true }).expect(201);
    await api().delete(`${P}/approvals/types/${travel.id}`).set(bearer(sa)).expect(404);

    // Expense and asset categories: description and remove.
    const bs = (await api().get(`${P}/budget`).set(bearer(sa)).expect(200)).body.data;
    await api()
      .put(`${P}/budget/categories`)
      .set(bearer(sa))
      .send({
        items: bs.categories.map((c: any) =>
          c.name === 'Hospitality'
            ? { id: c.id, name: c.name, active: true, remove: true }
            : { ...c, description: c.name === 'Training' ? 'Courses and workshops' : c.description },
        ),
      })
      .expect(200);
    const cats = (await api().get('/api/v1/budget/categories').set(bearer(bo.token)).expect(200)).body.items;
    expect(cats.map((c: any) => c.name)).not.toContain('Hospitality');
    expect(cats.find((c: any) => c.name === 'Training').description).toBe('Courses and workshops');
    const as = (await api().get(`${P}/assets`).set(bearer(sa)).expect(200)).body.data;
    const furniture = as.categories.find((c: any) => c.name === 'Furniture');
    await api().post('/api/v1/assets').set(bearer(bm.token)).send({ name: 'Desk', categoryId: furniture.id }).expect(201);
    await api()
      .put(`${P}/assets/categories`)
      .set(bearer(sa))
      .send({ items: as.categories.map((c: any) => (c.id === furniture.id ? { ...c, remove: true } : c)) })
      .expect(200);
    const assets = (await api().get('/api/v1/assets').set(bearer(bm.token)).expect(200)).body.data.items;
    expect(assets[0]).toMatchObject({ name: 'Desk', category: 'Furniture' });
    expect((await api().get('/api/v1/assets/categories').set(bearer(bm.token)).expect(200)).body.items.map((c: any) => c.name)).not.toContain('Furniture');

    // KPIs: removed from the list and from positions.
    const pms = (await api().get(`${P}/performance`).set(bearer(sa)).expect(200)).body.data;
    const k = pms.kpis[0];
    await api().delete(`${P}/performance/kpis/${k.id}`).set(bearer(sa)).expect(200);
    const after = (await api().get(`${P}/performance`).set(bearer(sa)).expect(200)).body.data;
    expect(after.kpis.map((x: any) => x.id)).not.toContain(k.id);

    // Visitor case types and leave types: description and remove.
    const vs = (await api().get(`${P}/visitor-settings`).set(bearer(sa)).expect(200)).body.data;
    const saved = (
      await api()
        .put(`${P}/visitor-settings`)
        .set(bearer(sa))
        .send({
          caseTypes: vs.caseTypes.map((c: any, i: number) =>
            i === 0 ? { ...c, remove: true } : { ...c, description: i === 1 ? 'Ask for the file number' : null },
          ),
        })
        .expect(200)
    ).body.data;
    expect(saved.caseTypes.map((c: any) => c.id)).not.toContain(vs.caseTypes[0].id);
    expect(saved.caseTypes[0].description).toBe('Ask for the file number');
    const ps = (await api().get(`${P}/people-settings`).set(bearer(sa)).expect(200)).body.data;
    const marriage = ps.leaveTypes.find((t: any) => t.name.startsWith('Marriage'));
    const ps2 = (
      await api()
        .put(`${P}/people-settings`)
        .set(bearer(sa))
        .send({ leaveTypes: ps.leaveTypes.map((t: any) => (t.id === marriage.id ? { ...t, remove: true } : t)) })
        .expect(200)
    ).body.data;
    expect(ps2.leaveTypes.map((t: any) => t.id)).not.toContain(marriage.id);
  });
});
