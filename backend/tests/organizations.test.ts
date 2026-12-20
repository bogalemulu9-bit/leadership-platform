import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, login, newBank, newUnit, newUser, setup, SUPER } from './helpers';

beforeAll(setup);
const sa = async () => (await login(SUPER.email, SUPER.password)).accessToken;

/** A government office created by the Super Admin, with its admin signed in. */
async function governmentOffice() {
  const token = await sa();
  const short = `GOV${Date.now().toString(36)}`.slice(0, 20);
  const email = `admin.${Date.now()}@${short.toLowerCase()}.gov.test`;
  const r = await api()
    .post('/api/v1/platform/banks')
    .set(bearer(token))
    .send({ name: 'Sidama Region Health Bureau', shortName: short, orgType: 'government', admin: { fullName: 'System Admin', email } })
    .expect(201);
  const first = await login(email, r.body.data.admin.temporaryPassword);
  await api()
    .post('/api/v1/auth/change-password')
    .set(bearer(first.accessToken))
    .send({ currentPassword: r.body.data.admin.temporaryPassword, newPassword: 'AdminPass2026' })
    .expect(200);
  const admin = (await login(email, 'AdminPass2026')).accessToken;
  return { id: r.body.data.bank.id as string, token, admin };
}

describe('any organisation, not only banks', () => {
  it('starts a government office with its own names, modules and checklist', async () => {
    const g = await governmentOffice();
    const org = (await api().get(`/api/v1/platform/banks/${g.id}`).set(bearer(g.token)).expect(200)).body.data;
    expect(org).toMatchObject({ orgType: 'government', orgWord: 'office' });
    expect(org.levelLabels.map((l: any) => l.label)).toEqual(['Regional Bureau', 'Zone', 'Woreda Office']);
    expect(org.roleLabels).toMatchObject({
      bank_admin: 'System Admin',
      regional_director: 'Bureau Head',
      area_manager: 'Zone Head',
      branch_manager: 'Woreda Head',
    });
    expect(org.modules).toMatchObject({ dashboard: false, watchlist: false, customers: false, tasks: true, letters: true });
    const me = (await api().get('/api/v1/me').set(bearer(g.admin)).expect(200)).body.data;
    expect(me.user.roleLabel).toBe('System Admin');
    expect(me.bank).toMatchObject({ orgType: 'government', orgWord: 'office' });
    const meta = (await api().get('/api/v1/admin/meta').set(bearer(g.admin)).expect(200)).body.data;
    expect(meta.levelLabels.map((l: any) => l.label)).toEqual(['Regional Bureau', 'Zone', 'Woreda Office']);
  });

  it('lets the Super Admin rename levels and positions, hide unused ones, and switch templates', async () => {
    const g = await governmentOffice();
    const base = `/api/v1/platform/banks/${g.id}`;
    // Only the Super Admin.
    await api()
      .put(`${base}/level-labels`)
      .set(bearer(g.admin))
      .send({ levels: ['A', 'B'] })
      .expect(403);
    await api()
      .put(`${base}/level-labels`)
      .set(bearer(g.token))
      .send({ levels: ['Regional Bureau', 'Zone', 'Woreda', 'Kebele'] })
      .expect(200);
    // A level that already has units cannot be removed.
    const r = await newUnit(g.admin, 'Sidama Bureau');
    const z = await newUnit(g.admin, 'Hawassa Zone', r.id);
    await newUnit(g.admin, 'Hawassa Zuria Woreda', z.id);
    await api()
      .put(`${base}/level-labels`)
      .set(bearer(g.token))
      .send({ levels: ['Bureau', 'Zone'] })
      .expect(422);
    await api()
      .put(`${base}/role-labels`)
      .set(bearer(g.token))
      .send({ labels: { area_officer: 'Zone Health Expert' }, hidden: ['branch_supervisor'] })
      .expect(200);
    await api()
      .put(`${base}/role-labels`)
      .set(bearer(g.token))
      .send({ hidden: ['bank_admin'] })
      .expect(422);
    const meta = (await api().get('/api/v1/admin/meta').set(bearer(g.admin)).expect(200)).body.data;
    expect(meta.roleLabels.area_officer).toBe('Zone Health Expert');
    expect(meta.hiddenRoles).toEqual(['branch_supervisor']);
    expect(meta.levelLabels.map((l: any) => l.label)).toEqual(['Regional Bureau', 'Zone', 'Woreda', 'Kebele']);
    // Back to the bank template (names only; modules stay as they are).
    await api().post(`${base}/template`).set(bearer(g.token)).send({ orgType: 'bank' }).expect(200);
    const org = (await api().get(base).set(bearer(g.token)).expect(200)).body.data;
    expect(org.roleLabels.area_manager).toBe('Area Manager');
    expect(org.hiddenRoles).toEqual([]);
    expect(org.modules.dashboard).toBe(false);
  });

  it('adds positions of the organisation’s own that work with the access of a standard one', async () => {
    const g = await governmentOffice();
    const base = `/api/v1/platform/banks/${g.id}`;
    const zone = await newUnit(g.admin, 'Gedeo Zone');
    const p = (await api().post(`${base}/positions`).set(bearer(g.token)).send({ name: 'Deputy Zone Head', baseRole: 'area_manager' }).expect(201)).body.data;
    await api().post(`${base}/positions`).set(bearer(g.token)).send({ name: 'deputy zone head', baseRole: 'area_officer' }).expect(409);
    expect((await api().get('/api/v1/admin/meta').set(bearer(g.admin))).body.data.positions).toEqual([
      expect.objectContaining({ name: 'Deputy Zone Head', baseRole: 'area_manager' }),
    ]);

    // The admin gives someone that position.
    const email = `deputy.${Date.now()}@gov.test`;
    const created = await api()
      .post('/api/v1/admin/users')
      .set(bearer(g.admin))
      .send({ fullName: 'Alemitu Tadesse', email, positionId: p.id, orgUnitId: zone.id })
      .expect(201);
    expect(created.body.data).toMatchObject({ roleKey: 'area_manager', positionId: p.id });
    await api()
      .post('/api/v1/admin/users')
      .set(bearer(g.admin))
      .send({ fullName: 'No Position', email: `x.${Date.now()}@gov.test` })
      .expect(422);
    const list = (await api().get('/api/v1/admin/users?q=Alemitu').set(bearer(g.admin)).expect(200)).body.items;
    expect(list[0].roleLabel).toBe('Deputy Zone Head');
    const first = await login(email, created.body.data.temporaryPassword);
    await api()
      .post('/api/v1/auth/change-password')
      .set(bearer(first.accessToken))
      .send({ currentPassword: created.body.data.temporaryPassword, newPassword: 'Deputy2026pass' })
      .expect(200);
    const deputy = (await login(email, 'Deputy2026pass')).accessToken;
    expect((await api().get('/api/v1/me').set(bearer(deputy))).body.data.user).toMatchObject({ role: 'area_manager', roleLabel: 'Deputy Zone Head' });

    // Changing the position's access changes it for everyone in it.
    const upd = (await api().patch(`${base}/positions/${p.id}`).set(bearer(g.token)).send({ baseRole: 'area_officer' }).expect(200)).body.data;
    expect(upd.usersUpdated).toBe(1);
    expect((await api().get('/api/v1/me').set(bearer(deputy))).body.data.user.role).toBe('area_officer');
    // Removing the position keeps the person and their access; the title becomes the standard one.
    expect((await api().delete(`${base}/positions/${p.id}`).set(bearer(g.token)).expect(200)).body.data.usersKept).toBe(1);
    expect((await api().get('/api/v1/me').set(bearer(deputy))).body.data.user).toMatchObject({ role: 'area_officer', roleLabel: 'Zone Expert' });
  });

  it('lets the Super Admin manage an organisation’s users, and only that organisation’s', async () => {
    const g = await governmentOffice();
    const other = await newBank();
    const otherUnit = await newUnit(other.adminToken, 'Other Region');
    const outsider = await newUser(other.adminToken, { roleKey: 'branch_officer', orgUnitId: otherUnit.id, fullName: 'Other Bank Person' });
    const zone = await newUnit(g.admin, 'Sidama Zone');
    const u = await newUser(g.admin, { roleKey: 'area_officer', orgUnitId: zone.id, fullName: 'Tigist Bekele' });
    const base = `/api/v1/platform/banks/${g.id}/users`;
    await api().get(base).set(bearer(g.admin)).expect(403);
    const list = (await api().get(`${base}?q=Tigist`).set(bearer(g.token)).expect(200)).body;
    expect(list.items).toEqual([expect.objectContaining({ id: u.id, roleLabel: 'Zone Expert' })]);
    const changed = (await api().patch(`${base}/${u.id}`).set(bearer(g.token)).send({ roleKey: 'area_manager', fullName: 'Tigist Bekele Alemu' }).expect(200))
      .body.data;
    expect(changed).toMatchObject({ roleKey: 'area_manager', roleLabel: 'Zone Head', fullName: 'Tigist Bekele Alemu' });
    // A user of another organisation cannot be reached through this one.
    await api().patch(`${base}/${outsider.id}`).set(bearer(g.token)).send({ status: 'disabled' }).expect(404);
    await api().post(`${base}/${outsider.id}/reset-password`).set(bearer(g.token)).expect(404);
    expect((await api().get('/api/v1/me').set(bearer(outsider.token))).status).toBe(200);
    // Reset: a new temporary password, old sessions end.
    const reset = (await api().post(`${base}/${u.id}/reset-password`).set(bearer(g.token)).expect(200)).body.data;
    expect(reset.temporaryPassword).toMatch(/.{10,}/);
    expect((await login(u.email, reset.temporaryPassword)).mustChangePassword).toBe(true);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    // Disable, and it shows in the organisation's audit log as done by the Super Admin.
    await api().patch(`${base}/${u.id}`).set(bearer(g.token)).send({ status: 'disabled' }).expect(200);
    const log = (await api().get('/api/v1/admin/audit-log?limit=20').set(bearer(g.admin)).expect(200)).body.items;
    expect(log.some((e: any) => e.entityId === u.id && e.action === 'reset_password')).toBe(true);
  });
});
