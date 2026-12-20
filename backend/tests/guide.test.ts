import { beforeAll, describe, expect, it } from 'vitest';
import { STANDARD_GUIDE } from '../src/modules/guide/guide.defaults';
import { SUPER, api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

describe('user guide', () => {
  it("starts every organisation with the standard guide, filtered by its modules and the person's position", async () => {
    const bank = await newBank();
    const unit = await newUnit(bank.adminToken, 'Branch');
    const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: unit.id, fullName: 'Officer' });
    const pages = (await api().get('/api/v1/guide').set(bearer(bo.token)).expect(200)).body.items;
    expect(pages.length).toBeGreaterThan(10);
    expect(pages.length).toBeLessThanOrEqual(STANDARD_GUIDE.length);
    // Pages meant for other positions (e.g. the Super Admin's) are not shown to an officer.
    const onlySuper = STANDARD_GUIDE.filter((g) => g.roles?.length && !g.roles.includes('branch_officer')).map((g) => g.title);
    expect(pages.map((p: any) => p.title)).not.toEqual(expect.arrayContaining(onlySuper.slice(0, 1)));
    const withImage = pages.find((p: any) => p.imageUrl);
    expect(withImage.imageUrl).toMatch(/\/guide-images\/.+\.jpg$/);
    await api().get(new URL(withImage.imageUrl).pathname).expect(200);
    // A module switched off takes its pages away.
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const withKnowledge = pages.filter((p: any) => p.moduleKey === 'knowledge').length;
    expect(withKnowledge).toBeGreaterThan(0);
    await api()
      .put(`/api/v1/platform/banks/${bank.bankId}/modules`)
      .set(bearer(sa))
      .send({ modules: { knowledge: false } })
      .expect(200);
    const after = (await api().get('/api/v1/guide').set(bearer(bo.token)).expect(200)).body.items;
    expect(after.filter((p: any) => p.moduleKey === 'knowledge')).toHaveLength(0);
  });

  it('lets the Super Admin change, add, hide, limit, reorder, upload pictures and reset the guide per organisation', async () => {
    const bank = await newBank();
    const other = await newBank();
    const unit = await newUnit(bank.adminToken, 'Branch');
    const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: unit.id, fullName: 'Officer' });
    const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: unit.id, fullName: 'Manager' });
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const P = `/api/v1/platform/banks/${bank.bankId}/guide`;
    const s = (await api().get(P).set(bearer(sa)).expect(200)).body.data;
    const first = s.pages[0];
    await api()
      .patch(`${P}/pages/${first.id}`)
      .set(bearer(sa))
      .send({ title: 'Welcome to our office system', steps: ['Open the app', 'Sign in'] })
      .expect(200);
    const img = (
      await api()
        .post(`${P}/image`)
        .set(bearer(sa))
        .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]), { filename: 'screen.png', contentType: 'image/png' })
        .expect(201)
    ).body.data;
    expect(img.image).toMatch(/^file:/);
    const added = (
      await api()
        .post(`${P}/pages`)
        .set(bearer(sa))
        .send({ moduleKey: 'tasks', title: 'Our rule for tasks', description: 'Close every task by Friday', image: img.image, roleKeys: ['branch_manager'] })
        .expect(201)
    ).body.data;
    await api().get(new URL(added.imageUrl).pathname).expect(200);
    await api()
      .post(`${P}/pages`)
      .set(bearer(sa))
      .send({ title: 'Bad picture', image: `file:${other.bankId}/x.png` })
      .expect(422);
    await api().patch(`${P}/pages/${s.pages[1].id}`).set(bearer(sa)).send({ active: false }).expect(200);

    const forBo = (await api().get('/api/v1/guide').set(bearer(bo.token)).expect(200)).body.items.map((p: any) => p.title);
    const forBm = (await api().get('/api/v1/guide').set(bearer(bm.token)).expect(200)).body.items.map((p: any) => p.title);
    expect(forBo[0]).toBe('Welcome to our office system');
    expect(forBo).not.toContain('Our rule for tasks');
    expect(forBm).toContain('Our rule for tasks');
    expect(forBo).not.toContain(s.pages[1].title);
    // The other organisation is unchanged.
    const otherPages = (await api().get(`/api/v1/platform/banks/${other.bankId}/guide`).set(bearer(sa)).expect(200)).body.data.pages;
    expect(otherPages[0].title).toBe(s.pages[0].title);

    // Reorder: the new page first.
    const ids = (await api().get(P).set(bearer(sa)).expect(200)).body.data.pages.map((p: any) => p.id);
    await api()
      .put(`${P}/order`)
      .set(bearer(sa))
      .send({ ids: [added.id, ...ids.filter((x: string) => x !== added.id)] })
      .expect(200);
    expect((await api().get('/api/v1/guide').set(bearer(bm.token)).expect(200)).body.items[0].title).toBe('Our rule for tasks');
    // Delete, add missing standard pages, reset.
    await api().delete(`${P}/pages/${first.id}`).set(bearer(sa)).expect(200);
    expect((await api().post(`${P}/add-missing`).set(bearer(sa)).expect(200)).body.data.added).toBe(1);
    const reset = (await api().post(`${P}/reset`).set(bearer(sa)).expect(200)).body.data;
    expect(reset).toHaveLength(STANDARD_GUIDE.length);
    // The organisation admin manages its own guide; staff cannot.
    await api().get('/api/v1/guide/setup').set(bearer(bank.adminToken)).expect(200);
    await api().get('/api/v1/guide/setup').set(bearer(bo.token)).expect(403);
  });
});
