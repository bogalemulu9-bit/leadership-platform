import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

describe('sign-in', () => {
  it('rejects a wrong password with a plain message', async () => {
    const { adminEmail } = await newBank();
    const res = await api().post('/api/v1/auth/login').send({ email: adminEmail, password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Email or password is not correct');
  });

  it('locks the account after 5 wrong passwords', async () => {
    const { adminEmail } = await newBank();
    for (let i = 0; i < 4; i++) await api().post('/api/v1/auth/login').send({ email: adminEmail, password: 'nope-nope-1' }).expect(401);
    const fifth = await api().post('/api/v1/auth/login').send({ email: adminEmail, password: 'nope-nope-1' });
    expect(fifth.status).toBe(423);
    const right = await api().post('/api/v1/auth/login').send({ email: adminEmail, password: 'AdminPass2026' });
    expect(right.status).toBe(423);
  });

  it('validates the email format', async () => {
    const res = await api().post('/api/v1/auth/login').send({ email: 'not-an-email', password: 'x' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields.email).toBeDefined();
  });

  it('forces a temporary password change before other routes work', async () => {
    const { adminToken } = await newBank();
    const created = await api()
      .post('/api/v1/admin/users')
      .set(bearer(adminToken))
      .send({ fullName: 'New Person', email: `np.${Date.now()}@x.test`, roleKey: 'bank_admin' });
    const first = await login(created.body.data.email, created.body.data.temporaryPassword);
    expect(first.mustChangePassword).toBe(true);
    await api().get('/api/v1/admin/users').set(bearer(first.accessToken)).expect(403);
    await api().get('/api/v1/me').set(bearer(first.accessToken)).expect(200);
    const weak = await api()
      .post('/api/v1/auth/change-password')
      .set(bearer(first.accessToken))
      .send({ currentPassword: created.body.data.temporaryPassword, newPassword: 'short' });
    expect(weak.status).toBe(422);
  });
});

describe('sessions', () => {
  it('rotates refresh tokens and ends all sessions when an old one is reused', async () => {
    const { adminEmail } = await newBank();
    const s1 = await login(adminEmail, 'AdminPass2026');
    const r1 = await api().post('/api/v1/auth/refresh').send({ refreshToken: s1.refreshToken }).expect(200);
    const s2 = r1.body.data;
    expect(s2.refreshToken).not.toBe(s1.refreshToken);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: s1.refreshToken }).expect(401);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: s2.refreshToken }).expect(401);
  });

  it('logout ends the session', async () => {
    const { adminEmail } = await newBank();
    const s = await login(adminEmail, 'AdminPass2026');
    await api().post('/api/v1/auth/logout').send({ refreshToken: s.refreshToken }).expect(200);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
  });

  it('a disabled user is signed out at once', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    await api().get('/api/v1/me').set(bearer(u.token)).expect(200);
    await api().patch(`/api/v1/admin/users/${u.id}`).set(bearer(adminToken)).send({ status: 'disabled' }).expect(200);
    await api().get('/api/v1/me').set(bearer(u.token)).expect(401);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
  });
});

describe('PIN', () => {
  it('sets a PIN, reopens the app with it and gives a step-up token', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    await api().post('/api/v1/auth/pin').set(bearer(u.token)).send({ password: u.password, pin: '111111' }).expect(422);
    await api().post('/api/v1/auth/pin').set(bearer(u.token)).send({ password: u.password, pin: '482915' }).expect(200);
    const me = await api().get('/api/v1/me').set(bearer(u.token));
    expect(me.body.data.user.hasPin).toBe(true);

    await api().post('/api/v1/auth/pin-login').send({ refreshToken: u.refreshToken, pin: '000001' }).expect(401);
    const ok = await api().post('/api/v1/auth/pin-login').send({ refreshToken: u.refreshToken, pin: '482915' }).expect(200);
    expect(ok.body.data.accessToken).toBeTruthy();

    const step = await api().post('/api/v1/auth/verify-pin').set(bearer(u.token)).send({ pin: '482915' }).expect(200);
    expect(step.body.data.stepUpToken).toBeTruthy();
  });

  it('switches the PIN off after 5 wrong tries', async () => {
    const { adminToken } = await newBank();
    const region = await newUnit(adminToken, 'Region');
    const u = await newUser(adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    await api().post('/api/v1/auth/pin').set(bearer(u.token)).send({ password: u.password, pin: '482915' }).expect(200);
    for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/verify-pin').set(bearer(u.token)).send({ pin: '000000' });
    const me = await api().get('/api/v1/me').set(bearer(u.token));
    expect(me.body.data.user.hasPin).toBe(false);
  });
});
