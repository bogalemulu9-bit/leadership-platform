import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { http } from '../src/integrations/http';
import { decryptJson } from '../src/lib/secrets';
import { mailAccess } from '../src/modules/mail/mail-auth.service';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);
const realFetch = http.fetch;
afterAll(() => {
  http.fetch = realFetch;
});

const TENANT = '11111111-2222-3333-4444-555555555555';
const CLIENT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const idToken = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

/** Fake Microsoft token endpoint. */
function fakeMicrosoft() {
  const calls: URLSearchParams[] = [];
  let n = 0;
  let refuse = false;
  http.fetch = async (url: string, init?: RequestInit) => {
    expect(url).toBe(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`);
    const p = new URLSearchParams(String(init?.body));
    calls.push(p);
    if (refuse) return Response.json({ error: 'invalid_grant', error_description: 'AADSTS70043: The refresh token has expired' }, { status: 400 });
    n++;
    return Response.json({
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
      expires_in: 3600,
      id_token: idToken({ preferred_username: 'Director@AwashBank.com', name: 'Regional Director' }),
    });
  };
  return { calls, refuseNext: () => (refuse = true) };
}

async function world() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'Region');
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
  // Email is off until the Super Admin switches it on.
  await withCtx(systemCtx, (trx) =>
    trx('bank_modules').insert({ bank_id: bank.bankId, module_key: 'email', enabled: true }).onConflict(['bank_id', 'module_key']).merge(),
  );
  return { bank, director };
}

describe('Sign in with Microsoft (Outlook / Microsoft 365)', () => {
  it('connects a mailbox without a password and keeps only encrypted tokens', async () => {
    const t = await world();
    // Not set up yet.
    const before = await api().get('/api/v1/mail/account').set(bearer(t.director.token)).expect(200);
    expect(before.body.data.microsoft).toBe(false);
    await api().post('/api/v1/mail/microsoft/start').set(bearer(t.director.token)).expect(422);

    // Bank Admin pastes the app registration from the bank's IT. The secret never comes back.
    await api().put('/api/v1/connections/microsoft').set(bearer(t.director.token)).send({ tenantId: TENANT, clientId: CLIENT, clientSecret: 's' }).expect(403);
    await api()
      .put('/api/v1/connections/microsoft')
      .set(bearer(t.bank.adminToken))
      .send({ tenantId: 'nope', clientId: CLIENT, clientSecret: 'secret-value-9876' })
      .expect(422);
    await api()
      .put('/api/v1/connections/microsoft')
      .set(bearer(t.bank.adminToken))
      .send({ tenantId: TENANT, clientId: CLIENT, clientSecret: 'secret-value-9876' })
      .expect(200);
    const conn = await api().get('/api/v1/connections/microsoft').set(bearer(t.bank.adminToken)).expect(200);
    expect(conn.body.data).toMatchObject({ enabled: true, tenantId: TENANT, clientId: CLIENT, clientSecret: '••••9876' });
    expect(conn.body.data.redirectUri).toMatch(/\/api\/v1\/hooks\/microsoft\/callback$/);
    expect(JSON.stringify(conn.body)).not.toContain('secret-value');

    // The person starts: a Microsoft page with PKCE (S256), the mail scopes and a one-time state.
    const start = await api().post('/api/v1/mail/microsoft/start').set(bearer(t.director.token)).expect(200);
    const url = new URL(start.body.data.url);
    expect(url.origin + url.pathname).toBe(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`);
    expect(url.searchParams.get('client_id')).toBe(CLIENT);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toContain('https://outlook.office.com/IMAP.AccessAsUser.All');
    expect(url.searchParams.get('scope')).toContain('offline_access');
    const state = url.searchParams.get('state')!;

    // Microsoft sends the person back with a code.
    const ms = fakeMicrosoft();
    const back = await api().get(`/api/v1/hooks/microsoft/callback?code=the-code&state=${state}`).expect(200);
    expect(back.text).toContain('Mailbox connected');
    expect(ms.calls[0].get('grant_type')).toBe('authorization_code');
    expect(ms.calls[0].get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(ms.calls[0].get('client_secret')).toBe('secret-value-9876');
    // The same link cannot be used twice.
    const again = await api().get(`/api/v1/hooks/microsoft/callback?code=the-code&state=${state}`).expect(400);
    expect(again.text).toContain('Sign-in expired');

    const acc = await api().get('/api/v1/mail/account').set(bearer(t.director.token)).expect(200);
    expect(acc.body.data.account).toMatchObject({ provider: 'm365', emailAddress: 'director@awashbank.com', status: 'active' });
    expect(acc.body.data.account.settings).toMatchObject({ imapHost: 'outlook.office365.com', smtpHost: 'smtp.office365.com', smtpPort: 587 });
    expect(JSON.stringify(acc.body)).not.toMatch(/refresh-|access-/);

    // The stored tokens are encrypted; a fresh access token is used for IMAP/SMTP; an old one is refreshed and rotated.
    const row = await withCtx(systemCtx, (trx) => trx('mail_accounts').where({ user_id: t.director.id }).first());
    expect(Buffer.from(row.credentialsEnc).toString('utf8')).not.toContain('refresh-1');
    expect(await mailAccess(row)).toMatchObject({ password: { accessToken: 'access-1' } });
    await withCtx(systemCtx, async (trx) => {
      const { encryptJson } = await import('../src/lib/secrets');
      await trx('mail_accounts')
        .where('id', row.id)
        .update({ credentials_enc: encryptJson({ ...decryptJson<any>(row.credentialsEnc), expiresAt: Date.now() - 1000 }) });
    });
    const old = await withCtx(systemCtx, (trx) => trx('mail_accounts').where('id', row.id).first());
    expect(await mailAccess(old)).toMatchObject({ password: { accessToken: 'access-2' } });
    expect(ms.calls[1].get('grant_type')).toBe('refresh_token');
    expect(ms.calls[1].get('refresh_token')).toBe('refresh-1');
    const rotated = await withCtx(systemCtx, (trx) => trx('mail_accounts').where('id', row.id).first());
    expect(decryptJson<any>(rotated.credentialsEnc).refreshToken).toBe('refresh-2');

    // When Microsoft ends the sign-in, the mailbox asks to sign in again.
    await withCtx(systemCtx, async (trx) => {
      const { encryptJson } = await import('../src/lib/secrets');
      await trx('mail_accounts')
        .where('id', row.id)
        .update({ credentials_enc: encryptJson({ ...decryptJson<any>(rotated.credentialsEnc), expiresAt: 0 }) });
    });
    ms.refuseNext();
    const stale = await withCtx(systemCtx, (trx) => trx('mail_accounts').where('id', row.id).first());
    await expect(mailAccess(stale)).rejects.toThrow(/sign in with Microsoft again/);
    const after = await api().get('/api/v1/mail/account').set(bearer(t.director.token)).expect(200);
    expect(after.body.data.account.status).toBe('reauth_needed');
  });

  it('shows Microsoft’s refusal plainly and rejects unknown or expired attempts', async () => {
    await api().get('/api/v1/hooks/microsoft/callback?code=x&state=made-up').expect(400);
    const t = await world();
    await api()
      .put('/api/v1/connections/microsoft')
      .set(bearer(t.bank.adminToken))
      .send({ tenantId: TENANT, clientId: CLIENT, clientSecret: 'secret-1' })
      .expect(200);
    const start = await api().post('/api/v1/mail/microsoft/start').set(bearer(t.director.token)).expect(200);
    const state = new URL(start.body.data.url).searchParams.get('state');
    const r = await api()
      .get(
        `/api/v1/hooks/microsoft/callback?error=consent_required&error_description=${encodeURIComponent('AADSTS65001: <b>admin</b> consent needed')}&state=${state}`,
      )
      .expect(400);
    expect(r.text).toContain('AADSTS65001: &lt;b&gt;admin&lt;/b&gt; consent needed');
    expect(r.text).not.toContain('<b>admin</b>');
  });
});
