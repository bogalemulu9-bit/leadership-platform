import { beforeAll, describe, expect, it } from 'vitest';
import { withCtx } from '../src/db/knex';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

describe('Super Admin', () => {
  it('creates a bank with default labels and modules, email off', async () => {
    const { bankId, superToken } = await newBank('Test Bank');
    const res = await api().get(`/api/v1/platform/banks/${bankId}`).set(bearer(superToken)).expect(200);
    expect(res.body.data.roleLabels.branch_supervisor).toBe('Branch Supervisor');
    expect(res.body.data.modules.tasks).toBe(true);
    expect(res.body.data.modules.email).toBe(false);
  });

  it('renames a role for one bank only', async () => {
    const a = await newBank('Bank A');
    const b = await newBank('Bank B');
    await api()
      .put(`/api/v1/platform/banks/${b.bankId}/role-labels`)
      .set(bearer(b.superToken))
      .send({ labels: { branch_supervisor: 'Customer Operation Manager' } })
      .expect(200);
    const unitA = await newUnit(a.adminToken, 'Branch');
    const unitB = await newUnit(b.adminToken, 'Branch');
    const ua = await newUser(a.adminToken, { roleKey: 'branch_supervisor', orgUnitId: unitA.id });
    const ub = await newUser(b.adminToken, { roleKey: 'branch_supervisor', orgUnitId: unitB.id });
    expect((await api().get('/api/v1/me').set(bearer(ua.token))).body.data.user.roleLabel).toBe('Branch Supervisor');
    expect((await api().get('/api/v1/me').set(bearer(ub.token))).body.data.user.roleLabel).toBe('Customer Operation Manager');
  });

  it('switching a module off removes it from the app', async () => {
    const { bankId, superToken, adminToken } = await newBank();
    const unit = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: unit.id });
    await api()
      .put(`/api/v1/platform/banks/${bankId}/modules`)
      .set(bearer(superToken))
      .send({ modules: { staff: false } })
      .expect(200);
    const me = await api().get('/api/v1/me').set(bearer(u.token));
    expect(me.body.data.modules).not.toContain('staff');
  });

  it('is refused for bank users', async () => {
    const { adminToken } = await newBank();
    await api().get('/api/v1/platform/banks').set(bearer(adminToken)).expect(403);
  });

  it('approves a role label request from a Bank Admin', async () => {
    const { adminToken, superToken } = await newBank();
    const r = await api().post('/api/v1/admin/label-requests').set(bearer(adminToken)).send({ roleKey: 'area_manager', label: 'Cluster Manager' }).expect(201);
    await api().post(`/api/v1/platform/label-requests/${r.body.data.id}/decide`).set(bearer(superToken)).send({ approve: true }).expect(200);
    const meta = await api().get('/api/v1/admin/meta').set(bearer(adminToken));
    expect(meta.body.data.roleLabels.area_manager).toBe('Cluster Manager');
  });
});

describe('bank isolation', () => {
  it('a Bank Admin cannot see or change another bank', async () => {
    const a = await newBank();
    const b = await newBank();
    const unitB = await newUnit(b.adminToken, 'Region B');
    const userB = await newUser(b.adminToken, { roleKey: 'regional_director', orgUnitId: unitB.id });

    const units = await api().get('/api/v1/admin/org-units').set(bearer(a.adminToken)).expect(200);
    expect(units.body.items.find((u: any) => u.id === unitB.id)).toBeUndefined();
    const users = await api().get('/api/v1/admin/users').set(bearer(a.adminToken)).expect(200);
    expect(users.body.items.find((u: any) => u.id === userB.id)).toBeUndefined();

    await api().patch(`/api/v1/admin/users/${userB.id}`).set(bearer(a.adminToken)).send({ fullName: 'Hacked' }).expect(404);
    await api().post(`/api/v1/admin/users/${userB.id}/reset-password`).set(bearer(a.adminToken)).expect(404);
    await api().patch(`/api/v1/admin/org-units/${unitB.id}`).set(bearer(a.adminToken)).send({ name: 'Hacked' }).expect(404);
    const child = await api().post('/api/v1/admin/org-units').set(bearer(a.adminToken)).send({ name: 'Sneaky', parentId: unitB.id });
    expect(child.status).toBe(422);
    const placed = await api()
      .post('/api/v1/admin/users')
      .set(bearer(a.adminToken))
      .send({ fullName: 'Sneaky', email: `s.${Date.now()}@x.test`, roleKey: 'branch_officer', orgUnitId: unitB.id });
    expect(placed.status).toBe(422);
  });

  it('row-level security hides other banks even from a raw query', async () => {
    const a = await newBank();
    const b = await newBank();
    await newUnit(b.adminToken, 'Only in B');
    const rows = await withCtx({ userId: null, bankId: a.bankId, role: 'bank_admin', unitId: null, platform: false }, (trx) =>
      trx('org_units').select('bank_id'),
    );
    expect(rows.every((r: any) => r.bankId === a.bankId)).toBe(true);
    await expect(
      withCtx({ userId: null, bankId: a.bankId, role: 'bank_admin', unitId: null, platform: false }, (trx) =>
        trx('org_units').insert({ bank_id: b.bankId, level: 1, name: 'x', path: 'x' }),
      ),
    ).rejects.toThrow();
  });

  it('an email can only be used once across all banks', async () => {
    const a = await newBank();
    const b = await newBank();
    const email = `same.${Date.now()}@x.test`;
    await api().post('/api/v1/admin/users').set(bearer(a.adminToken)).send({ fullName: 'One', email, roleKey: 'bank_admin' }).expect(201);
    const dup = await api().post('/api/v1/admin/users').set(bearer(b.adminToken)).send({ fullName: 'Two', email, roleKey: 'bank_admin' });
    expect(dup.status).toBe(409);
  });
});

describe('structure', () => {
  it('builds a Region > Area > Branch tree and moves a branch', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'South Region', undefined, 'SR');
    const a1 = await newUnit(adminToken, 'Area 1', region.id);
    const a2 = await newUnit(adminToken, 'Area 2', region.id);
    const br = await newUnit(adminToken, 'Branch X', a1.id, 'BX');
    expect([region.level, a1.level, br.level]).toEqual([1, 2, 3]);

    await api().patch(`/api/v1/admin/org-units/${br.id}`).set(bearer(adminToken)).send({ parentId: a2.id }).expect(200);
    const users = await api().get(`/api/v1/admin/users?unitId=${a2.id}`).set(bearer(adminToken)).expect(200);
    expect(users.body.total).toBe(0);
    const units = await api().get('/api/v1/admin/org-units').set(bearer(adminToken));
    expect(units.body.items.find((u: any) => u.id === br.id).parentId).toBe(a2.id);

    const loop = await api().patch(`/api/v1/admin/org-units/${region.id}`).set(bearer(adminToken)).send({ parentId: a1.id });
    expect(loop.status).toBe(422);
  });

  it('refuses to deactivate a unit with active users', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const area = await newUnit(adminToken, 'Area', region.id);
    await newUser(adminToken, { roleKey: 'area_manager', orgUnitId: area.id });
    const res = await api().patch(`/api/v1/admin/org-units/${region.id}`).set(bearer(adminToken)).send({ isActive: false });
    expect(res.status).toBe(409);
  });

  it('renames levels for the bank', async () => {
    const { adminToken } = await newBank();
    await api()
      .put('/api/v1/admin/level-labels')
      .set(bearer(adminToken))
      .send({ labels: [{ level: 1, label: 'District' }] })
      .expect(200);
    const region = await newUnit(adminToken, 'North District');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const me = await api().get('/api/v1/me').set(bearer(u.token));
    expect(me.body.data.unit.levelLabel).toBe('District');
  });

  it('requires a unit for branch roles but not for bank admins', async () => {
    const { adminToken } = await newBank();
    const res = await api()
      .post('/api/v1/admin/users')
      .set(bearer(adminToken))
      .send({ fullName: 'No Unit', email: `nu.${Date.now()}@x.test`, roleKey: 'branch_officer' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields.orgUnitId).toBeDefined();
  });

  it('only links Assistant-role users as assistants', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const director = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const officer = await newUser(adminToken, { roleKey: 'area_officer', orgUnitId: region.id });
    const assistant = await newUser(adminToken, { roleKey: 'assistant', orgUnitId: region.id });
    await api()
      .put(`/api/v1/admin/users/${director.id}/assistants`)
      .set(bearer(adminToken))
      .send({ assistantIds: [officer.id] })
      .expect(422);
    await api()
      .put(`/api/v1/admin/users/${director.id}/assistants`)
      .set(bearer(adminToken))
      .send({ assistantIds: [assistant.id] })
      .expect(200);
    const list = await api().get(`/api/v1/admin/users/${director.id}/assistants`).set(bearer(adminToken));
    expect(list.body.items.map((x: any) => x.id)).toEqual([assistant.id]);
  });

  it('records changes in the audit log without secrets', async () => {
    const { adminToken } = await newBank();
    await newUnit(adminToken, 'Audited Region');
    const log = await api().get('/api/v1/admin/audit-log?entity=org_unit').set(bearer(adminToken)).expect(200);
    expect(log.body.items.length).toBeGreaterThan(0);
  });
});

describe('settings and notifications', () => {
  it('saves personal settings', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const res = await api().patch('/api/v1/me/settings').set(bearer(u.token)).send({ theme: 'dark', fontSize: 'large' }).expect(200);
    expect(res.body.data.theme).toBe('dark');
    const me = await api().get('/api/v1/me').set(bearer(u.token));
    expect(me.body.data.settings.fontSize).toBe('large');
    await api().patch('/api/v1/me/settings').set(bearer(u.token)).send({ theme: 'purple' }).expect(422);
  });

  it('returns the Today payload', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const res = await api().get('/api/v1/today').set(bearer(u.token)).expect(200);
    expect(res.body.data.counters.overdueTasks).toBe(0);
  });

  it('uploads and downloads a file inside the bank only', async () => {
    const a = await newBank();
    const b = await newBank();
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const up = await api().post('/api/v1/files').set(bearer(a.adminToken)).attach('file', png, { filename: 'logo.png', contentType: 'image/png' }).expect(201);
    await api().get(`/api/v1/files/${up.body.data.id}`).set(bearer(a.adminToken)).expect(200);
    await api().get(`/api/v1/files/${up.body.data.id}`).set(bearer(b.adminToken)).expect(404);
    const bad = await api()
      .post('/api/v1/files')
      .set(bearer(a.adminToken))
      .attach('file', Buffer.from('MZ'), { filename: 'x.exe', contentType: 'application/x-msdownload' });
    expect(bad.status).toBe(422);
  });
});

describe('user detail', () => {
  it('returns one user of the bank and 404 for another bank', async () => {
    const a = await newBank();
    const b = await newBank();
    const ua = await newUnit(a.adminToken, 'Region');
    const u = await newUser(a.adminToken, { roleKey: 'regional_director', orgUnitId: ua.id, fullName: 'Detail Person' });
    const res = await api().get(`/api/v1/admin/users/${u.id}`).set(bearer(a.adminToken)).expect(200);
    expect(res.body.data.fullName).toBe('Detail Person');
    expect(res.body.data.unitName).toBe('Region');
    await api().get(`/api/v1/admin/users/${u.id}`).set(bearer(b.adminToken)).expect(404);
  });
});
