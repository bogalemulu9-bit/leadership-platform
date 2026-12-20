import request from 'supertest';
import { createApp } from '../src/app';
import { systemCtx, withCtx } from '../src/db/knex';
import { migrateLatest } from '../src/db/migrate';
import { seedSuperAdmin } from '../src/db/seed';

export const app = createApp();
export const api = () => request(app);

export const SUPER = { email: 'super@test.local', password: 'SuperAdmin2026' };

let ready: Promise<void> | null = null;
export function setup() {
  ready ??= (async () => {
    await migrateLatest();
    await withCtx(systemCtx, (trx) => seedSuperAdmin(trx, SUPER.email, SUPER.password));
  })();
  return ready;
}

export async function login(email: string, password: string) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { accessToken: string; refreshToken: string; mustChangePassword: boolean };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let counter = 0;
/** Create a bank through the Super Admin API, then activate its first admin. Returns the admin's token. */
export async function newBank(name = `Bank ${++counter}`, orgType?: string) {
  const sa = await login(SUPER.email, SUPER.password);
  const short = `B${Date.now().toString(36)}${counter}`.slice(0, 20);
  const adminEmail = `admin${counter}.${Date.now()}@${short.toLowerCase()}.test`;
  const res = await api()
    .post('/api/v1/platform/banks')
    .set(bearer(sa.accessToken))
    .send({ name, shortName: short, ...(orgType ? { orgType } : {}), admin: { fullName: `${name} Admin`, email: adminEmail } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  const temp = res.body.data.admin.temporaryPassword;
  const first = await login(adminEmail, temp);
  const newPassword = 'AdminPass2026';
  await api().post('/api/v1/auth/change-password').set(bearer(first.accessToken)).send({ currentPassword: temp, newPassword }).expect(200);
  const admin = await login(adminEmail, newPassword);
  return { bankId: res.body.data.bank.id as string, adminToken: admin.accessToken, adminEmail, superToken: sa.accessToken };
}

/** Create a user with the admin API and return a signed-in token after the password change. */
export async function newUser(adminToken: string, body: { roleKey: string; orgUnitId?: string | null; fullName?: string }) {
  const email = `u${++counter}.${Date.now()}@user.test`;
  const res = await api()
    .post('/api/v1/admin/users')
    .set(bearer(adminToken))
    .send({ fullName: body.fullName ?? `User ${counter}`, email, roleKey: body.roleKey, orgUnitId: body.orgUnitId });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  const temp = res.body.data.temporaryPassword;
  const first = await login(email, temp);
  const password = 'UserPass2026';
  await api().post('/api/v1/auth/change-password').set(bearer(first.accessToken)).send({ currentPassword: temp, newPassword: password }).expect(200);
  const s = await login(email, password);
  return { id: res.body.data.id as string, email, password, token: s.accessToken, refreshToken: s.refreshToken };
}

export async function newUnit(adminToken: string, name: string, parentId?: string, code?: string) {
  const res = await api().post('/api/v1/admin/org-units').set(bearer(adminToken)).send({ name, parentId, code });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data as { id: string; level: number };
}
