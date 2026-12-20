import { normalizePhone, smsSegments } from '@blp/shared';
import { ImapFlow } from 'imapflow';
import net from 'node:net';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { http } from '../src/integrations/http';
import { testOutbox } from '../src/integrations/sms';
import { runJobsOnce } from '../src/lib/jobs';
import { decryptJson } from '../src/lib/secrets';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

const realFetch = http.fetch;
afterAll(() => {
  http.fetch = realFetch;
});
type Call = { url: string; body: any };
/** Replace outgoing HTTP with a fake; returns the list of calls. */
function fakeHttp(answer: (url: string, body: any) => { status?: number; json: any }) {
  const calls: Call[] = [];
  http.fetch = async (url: string, init?: RequestInit) => {
    const raw = init?.body ? String(init.body) : '';
    let body: any = raw;
    try {
      body = JSON.parse(raw);
    } catch {
      /* form body */
    }
    calls.push({ url, body });
    const a = answer(url, body);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}
const telegramOk = (url: string) => ({
  json: url.endsWith('/getMe')
    ? { ok: true, result: { username: 'demo_bank_bot', first_name: 'Demo Bank' } }
    : url.endsWith('/sendMessage')
      ? { ok: true, result: { message_id: 77 } }
      : { ok: true, result: true },
});

async function team() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const a1 = await newUnit(bank.adminToken, 'Area 1', region.id);
  const a2 = await newUnit(bank.adminToken, 'Area 2', region.id);
  const b11 = await newUnit(bank.adminToken, 'Branch 11', a1.id);
  const b21 = await newUnit(bank.adminToken, 'Branch 21', a2.id);
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director' });
  const am1 = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: a1.id, fullName: 'Area Manager 1' });
  const bm11 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: b11.id, fullName: 'Manager 11' });
  const bm21 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: b21.id, fullName: 'Manager 21' });
  const assistant = await newUser(bank.adminToken, { roleKey: 'assistant', orgUnitId: region.id, fullName: 'Hana Assistant' });
  await api().patch(`/api/v1/admin/users/${bm11.id}`).set(bearer(bank.adminToken)).send({ phone: '0911 11 11 11' }).expect(200);
  await api()
    .put(`/api/v1/admin/users/${director.id}/assistants`)
    .set(bearer(bank.adminToken))
    .send({ assistantIds: [assistant.id] })
    .expect(200);
  return { bank, units: { region, a1, a2, b11, b21 }, director, am1, bm11, bm21, assistant };
}
async function pin(u: { token: string; password: string }) {
  await api().post('/api/v1/auth/pin').set(bearer(u.token)).send({ password: u.password, pin: '482915' });
  return (await api().post('/api/v1/auth/verify-pin').set(bearer(u.token)).send({ pin: '482915' })).body.data.stepUpToken as string;
}
const runAll = async () => {
  while ((await runJobsOnce()) > 0);
};
const due = () => withCtx(systemCtx, (trx) => trx('jobs').update({ run_at: trx.fn.now() }).where('status', 'queued'));

describe('rules', () => {
  it('counts SMS parts (Amharic uses Unicode) and normalizes Ethiopian numbers', () => {
    expect(smsSegments('Meeting at 9').segments).toBe(1);
    expect(smsSegments('x'.repeat(161)).segments).toBe(2);
    expect(smsSegments('ነገ ጠዋት 3 ሰዓት ስብሰባ አለ').encoding).toBe('Unicode');
    expect(smsSegments('ሀ'.repeat(71)).segments).toBe(2);
    expect(normalizePhone('0911 23 45 67')).toBe('+251911234567');
    expect(normalizePhone('251911234567')).toBe('+251911234567');
    expect(normalizePhone('12345')).toBeNull();
  });
});

describe('connections', () => {
  it('stores SMS and Telegram secrets encrypted and never shows them', async () => {
    const t = await team();
    await api().put('/api/v1/connections/sms').set(bearer(t.director.token)).send({ provider: 'test' }).expect(403);
    await api().put('/api/v1/connections/sms').set(bearer(t.bank.adminToken)).send({ provider: 'africastalking', username: 'blp' }).expect(422);
    await api()
      .put('/api/v1/connections/sms')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'africastalking', username: 'blp', apiKey: 'atsk_secret_key_123456' })
      .expect(200);
    // Saving again with the key left empty keeps it.
    await api()
      .put('/api/v1/connections/sms')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'africastalking', username: 'blp', senderId: 'AWASH' })
      .expect(200);
    const calls = fakeHttp(telegramOk);
    await api().put('/api/v1/connections/telegram').set(bearer(t.bank.adminToken)).send({ botToken: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi' }).expect(200);
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['getMe', 'setWebhook']);
    const g = await api().get('/api/v1/connections').set(bearer(t.bank.adminToken)).expect(200);
    const text = JSON.stringify(g.body);
    expect(text).not.toContain('atsk_secret_key_123456');
    expect(text).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi');
    expect(g.body.data.sms.config).toMatchObject({ username: 'blp', senderId: 'AWASH', apiKey: '••••3456' });
    expect(g.body.data.telegram.botUsername).toBe('demo_bank_bot');
    const raw = await withCtx(systemCtx, (trx) => trx('integrations').where({ bank_id: t.bank.bankId, kind: 'sms' }).first());
    expect(raw.configEnc.toString('utf8')).not.toContain('atsk');
    expect(decryptJson(raw.configEnc).apiKey).toBe('atsk_secret_key_123456');
  });
});

describe('broadcasts and VIPs', () => {
  it('sends by app and SMS inside the sender’s area, asks for PIN for SMS, and logs every delivery', async () => {
    const t = await team();
    await api().put('/api/v1/connections/sms').set(bearer(t.bank.adminToken)).send({ provider: 'test' }).expect(200);
    const msg = { message: 'Submit the Q1 deposit plan by Friday', target: { type: 'role', roleKey: 'branch_manager' }, channels: ['app', 'sms'] };
    const p = await api().post('/api/v1/broadcasts/preview').set(bearer(t.director.token)).send(msg).expect(200);
    expect(p.body.data).toMatchObject({ recipients: 2, withoutPhone: ['Manager 21'], sms: { recipients: 1, segments: 1, total: 1 } });

    await api().post('/api/v1/broadcasts').set(bearer(t.director.token)).send(msg).expect(403);
    const sent = await api()
      .post('/api/v1/broadcasts')
      .set(bearer(t.director.token))
      .send({ ...msg, stepUpToken: await pin(t.director) })
      .expect(201);
    const n = await api().get('/api/v1/notifications').set(bearer(t.bm21.token));
    expect(n.body.items[0]).toMatchObject({ title: 'Message from Director', body: msg.message });

    const before = testOutbox.length;
    await runAll();
    expect(testOutbox.slice(before)).toEqual([expect.objectContaining({ to: '+251911111111', text: `${msg.message}\n- Director` })]);
    const d = await api().get(`/api/v1/broadcasts/${sent.body.data.id}`).set(bearer(t.director.token)).expect(200);
    expect(d.body.data.stats).toEqual({ 'app.sent': 2, 'sms.sent': 1, 'sms.skipped': 1 });

    // Area manager: own area only; no VIPs; branch managers cannot broadcast.
    await api()
      .post('/api/v1/broadcasts/preview')
      .set(bearer(t.am1.token))
      .send({ ...msg, channels: ['app'], target: { type: 'unit', unitId: t.units.a2.id } })
      .expect(422);
    const own = await api()
      .post('/api/v1/broadcasts/preview')
      .set(bearer(t.am1.token))
      .send({ ...msg, channels: ['app'], target: { type: 'unit', unitId: t.units.a1.id } })
      .expect(200);
    expect(own.body.data.names).toEqual(['Manager 11']);
    await api()
      .post('/api/v1/broadcasts/preview')
      .set(bearer(t.am1.token))
      .send({ ...msg, channels: ['sms'], target: { type: 'vip' } })
      .expect(403);
    await api().post('/api/v1/broadcasts/preview').set(bearer(t.bm11.token)).send(msg).expect(403);
  });

  it('reaches only VIPs with recorded consent, by SMS only, and respects opt-out', async () => {
    const t = await team();
    await api().put('/api/v1/connections/sms').set(bearer(t.bank.adminToken)).send({ provider: 'test' }).expect(200);
    await api().get('/api/v1/vips').set(bearer(t.am1.token)).expect(403);
    await api().post('/api/v1/vips').set(bearer(t.director.token)).send({ name: 'Bad Number', phone: '12' }).expect(422);
    await api().post('/api/v1/vips').set(bearer(t.director.token)).send({ name: 'VP Retail', phone: '0911000001', consentDate: '2026-12-01' }).expect(422); // method missing
    const ceo = await api()
      .post('/api/v1/vips')
      .set(bearer(t.director.token))
      .send({ name: 'CEO Office', phone: '0911000002', title: 'CEO', consentDate: '2026-12-01', consentMethod: 'written' })
      .expect(201);
    const vp = await api().post('/api/v1/vips').set(bearer(t.director.token)).send({ name: 'VP Credit', phone: '0911000003' }).expect(201);
    expect(ceo.body.data.canReceive).toBe(true);
    expect(vp.body.data.canReceive).toBe(false);

    const base = { message: 'South Region passed 5 billion birr deposits today.', target: { type: 'vip' }, channels: ['sms'] };
    await api()
      .post('/api/v1/broadcasts/preview')
      .set(bearer(t.director.token))
      .send({ ...base, channels: ['app', 'sms'] })
      .expect(422);
    await api()
      .post('/api/v1/broadcasts/preview')
      .set(bearer(t.director.token))
      .send({ ...base, target: { type: 'vip', contactIds: [vp.body.data.id] } })
      .expect(422);
    const p = await api().post('/api/v1/broadcasts/preview').set(bearer(t.director.token)).send(base).expect(200);
    expect(p.body.data.names).toEqual(['CEO Office']);

    const s = await api()
      .post('/api/v1/broadcasts')
      .set(bearer(t.director.token))
      .send({ ...base, stepUpToken: await pin(t.director) })
      .expect(201);
    // The CEO opts out before the queue runs: the SMS is not sent.
    await api().patch(`/api/v1/vips/${ceo.body.data.id}`).set(bearer(t.director.token)).send({ optedOut: true }).expect(200);
    await runAll();
    const d = await api().get(`/api/v1/broadcasts/${s.body.data.id}`).set(bearer(t.director.token)).expect(200);
    expect(d.body.data.deliveries[0]).toMatchObject({ name: 'CEO Office', status: 'skipped', error: 'Opted out' });
  });

  it('retries a provider outage and stops on a refused request', async () => {
    const t = await team();
    await api().put('/api/v1/connections/sms').set(bearer(t.bank.adminToken)).send({ provider: 'africastalking', username: 'blp', apiKey: 'k' }).expect(200);
    let status = 503;
    const calls = fakeHttp(() => ({
      status,
      json: status === 200 ? { SMSMessageData: { Recipients: [{ status: 'Success', messageId: 'ATX1' }] } } : { error: 'busy' },
    }));
    const token = await pin(t.director);
    const s = await api()
      .post('/api/v1/broadcasts')
      .set(bearer(t.director.token))
      .send({ message: 'Test', target: { type: 'users', userIds: [t.bm11.id] }, channels: ['sms'], stepUpToken: token })
      .expect(201);
    await runAll();
    let d = await api().get(`/api/v1/broadcasts/${s.body.data.id}`).set(bearer(t.director.token));
    expect(d.body.data.deliveries[0].status).toBe('queued'); // will retry
    status = 200;
    await due();
    await runAll();
    d = await api().get(`/api/v1/broadcasts/${s.body.data.id}`).set(bearer(t.director.token));
    expect(d.body.data.deliveries[0].status).toBe('sent');
    expect(calls.at(-1)!.body).toContain('to=%2B251911111111');

    status = 401;
    const s2 = await api()
      .post('/api/v1/broadcasts')
      .set(bearer(t.director.token))
      .send({ message: 'Test 2', target: { type: 'users', userIds: [t.bm11.id] }, channels: ['sms'], stepUpToken: token })
      .expect(201);
    await runAll();
    d = await api().get(`/api/v1/broadcasts/${s2.body.data.id}`).set(bearer(t.director.token));
    expect(d.body.data.deliveries[0]).toMatchObject({ status: 'failed' });
    expect(d.body.data.deliveries[0].error).toContain('401');
  });
});

describe('hub', () => {
  it('builds team groups from the structure, keeps them to their members, and counts unread', async () => {
    const t = await team();
    const list = await api().get('/api/v1/hub').set(bearer(t.bm11.token)).expect(200);
    expect(list.body.items.map((c: any) => c.name).sort()).toEqual(['Area 1', 'Branch 11', 'South Region']);
    const branch = list.body.items.find((c: any) => c.name === 'Branch 11');
    expect(branch.members).toBe(1);
    const region = list.body.items.find((c: any) => c.name === 'South Region');

    await api().post(`/api/v1/hub/${region.id}/messages`).set(bearer(t.director.token)).send({ body: 'Good morning team' }).expect(201);
    await api().get(`/api/v1/hub/${branch.id}/messages`).set(bearer(t.bm21.token)).expect(404);
    await api().post(`/api/v1/hub/${branch.id}/messages`).set(bearer(t.director.token)).send({ body: 'x' }).expect(404); // not a member of the branch group
    const today = await api().get('/api/v1/today').set(bearer(t.bm21.token)).expect(200);
    expect(today.body.data.counters.unreadMessages).toBe(1);
    const read = await api().get(`/api/v1/hub/${region.id}/messages`).set(bearer(t.bm21.token)).expect(200);
    expect(read.body.data.messages[0]).toMatchObject({ body: 'Good morning team', senderName: 'Director' });
    expect((await api().get('/api/v1/today').set(bearer(t.bm21.token))).body.data.counters.unreadMessages).toBe(0);
  });

  it('connects a Telegram group with a code and carries messages both ways', async () => {
    const t = await team();
    const calls = fakeHttp(telegramOk);
    await api().put('/api/v1/connections/telegram').set(bearer(t.bank.adminToken)).send({ botToken: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi' }).expect(200);
    const integ = await withCtx(systemCtx, (trx) => trx('integrations').where({ bank_id: t.bank.bankId, kind: 'telegram' }).first());
    const secret = decryptJson(integ.configEnc).webhookSecret;
    const hook = `/api/v1/hooks/telegram/${integ.id}`;

    await api().post('/api/v1/hub/telegram').set(bearer(t.bm11.token)).send({ name: 'x', orgUnitId: t.units.b11.id }).expect(403);
    const link = await api().post('/api/v1/hub/telegram').set(bearer(t.am1.token)).send({ name: 'Area 1 managers', orgUnitId: t.units.a1.id }).expect(201);
    expect(link.body.data.botUsername).toBe('demo_bank_bot');

    const update = (text: string, id = 1) => ({
      update_id: id,
      message: {
        message_id: id,
        date: Math.floor(Date.now() / 1000),
        chat: { id: -100555, title: 'Area 1 Managers (Telegram)' },
        from: { first_name: 'Abel', last_name: 'T.' },
        text,
      },
    });
    await api()
      .post(hook)
      .set('X-Telegram-Bot-Api-Secret-Token', 'wrong')
      .send(update(`/connect ${link.body.data.code}`))
      .expect(401);
    await api()
      .post(hook)
      .set('X-Telegram-Bot-Api-Secret-Token', secret)
      .send(update(`/connect ${link.body.data.code}`))
      .expect(200);
    await new Promise((r) => setTimeout(r, 150));
    expect(calls.at(-1)!.body.text).toContain('now connected');
    await api().post(hook).set('X-Telegram-Bot-Api-Secret-Token', secret).send(update('Cash delivery delayed at Branch 11', 2)).expect(200);
    await new Promise((r) => setTimeout(r, 150));

    const hub = await api().get('/api/v1/hub').set(bearer(t.bm11.token)).expect(200);
    const tgGroup = hub.body.items.find((c: any) => c.kind === 'telegram');
    expect(tgGroup).toMatchObject({ name: 'Area 1 Managers (Telegram)', unread: 1, last: { body: 'Cash delivery delayed at Branch 11', sender: 'Abel T.' } });
    expect((await api().get('/api/v1/hub').set(bearer(t.bm21.token))).body.items.some((c: any) => c.kind === 'telegram')).toBe(false);

    await api().post(`/api/v1/hub/${tgGroup.id}/messages`).set(bearer(t.bm11.token)).send({ body: 'Noted, calling the cash centre' }).expect(201);
    await runAll();
    expect(calls.at(-1)!.body).toMatchObject({ chat_id: '-100555', text: 'Manager 11: Noted, calling the cash centre' });
  });
});

// ---------------- Email (needs the local IMAP server: deploy/test-mail/start.sh) ----------------

const imapUp = await new Promise<boolean>((resolve) => {
  const s = net.connect(1143, '127.0.0.1');
  s.once('connect', () => (s.destroy(), resolve(true)));
  s.once('error', () => resolve(false));
});

describe.skipIf(!imapUp)('email over IMAP/SMTP', () => {
  const received: { from: string; to: string[]; raw: string }[] = [];
  let smtp: SMTPServer;
  const imapCfg = (user: string) => ({ host: '127.0.0.1', port: 1143, secure: false, auth: { user, pass: 'Secret2026' }, logger: false as const });

  beforeAll(async () => {
    smtp = new SMTPServer({
      secure: false,
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      onAuth: (a, _s, cb) => (a.password === 'Secret2026' ? cb(null, { user: a.username }) : cb(new Error('Invalid login'))),
      onData(stream, session, cb) {
        const chunks: Buffer[] = [];
        stream.on('data', (c) => chunks.push(c));
        stream.on('end', () => {
          received.push({
            from: (session.envelope.mailFrom as any).address,
            to: session.envelope.rcptTo.map((r) => r.address),
            raw: Buffer.concat(chunks).toString(),
          });
          cb();
        });
      },
    });
    await new Promise<void>((r) => smtp.listen(2525, '127.0.0.1', r));
    // Empty both mailboxes, then put one message with an attachment in the director's inbox.
    for (const user of ['director@mail.test', 'hana@mail.test']) {
      const c = new ImapFlow(imapCfg(user));
      await c.connect();
      for (const box of ['INBOX', 'Sent']) {
        const lock = await c.getMailboxLock(box);
        if ((c.mailbox as any).exists) await c.messageDelete('1:*');
        lock.release();
      }
      await c.logout();
    }
    const c = new ImapFlow(imapCfg('director@mail.test'));
    await c.connect();
    await c.append(
      'INBOX',
      [
        'From: VP Retail <vp.retail@hq.test>',
        'To: director@mail.test',
        'Subject: Q1 deposit targets',
        'Message-ID: <q1-targets@hq.test>',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="b1"',
        '',
        '--b1',
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Please find the Q1 targets attached.',
        '--b1',
        'Content-Type: text/csv; name="targets.csv"',
        'Content-Disposition: attachment; filename="targets.csv"',
        '',
        'branch,target',
        'B11,62000000',
        '--b1--',
        '',
      ].join('\r\n'),
    );
    await c.logout();
  });
  afterAll(() => new Promise<void>((r) => smtp?.close(r)));

  it('connects a mailbox, reads mail with attachments, sends with CC/BCC and attachments, and saves to Sent', async () => {
    const t = await team();
    await api().get('/api/v1/mail/account').set(bearer(t.director.token)).expect(403); // module off by default
    await api()
      .put(`/api/v1/platform/banks/${t.bank.bankId}/modules`)
      .set(bearer(t.bank.superToken))
      .send({ modules: { email: true } })
      .expect(200);
    const acct = {
      emailAddress: 'director@mail.test',
      password: 'Secret2026',
      imapHost: '127.0.0.1',
      imapPort: 1143,
      imapSecure: false,
      smtpHost: '127.0.0.1',
      smtpPort: 2525,
      smtpSecure: false,
    };
    const bad = await api()
      .put('/api/v1/mail/account')
      .set(bearer(t.director.token))
      .send({ ...acct, password: 'wrong' })
      .expect(422);
    expect(bad.body.error.message).toContain('IMAP');
    const ok = await api().put('/api/v1/mail/account').set(bearer(t.director.token)).send(acct).expect(200);
    expect(ok.body.data.settings.sentFolder).toBe('Sent');
    expect(JSON.stringify(ok.body)).not.toContain('Secret2026');

    const inbox = await api().get('/api/v1/mail/messages?refresh=1').set(bearer(t.director.token)).expect(200);
    expect(inbox.body.data.items).toHaveLength(1);
    expect(inbox.body.data.items[0]).toMatchObject({ subject: 'Q1 deposit targets', fromName: 'VP Retail', hasAttachments: true, isRead: false });
    expect((await api().get('/api/v1/today').set(bearer(t.director.token))).body.data.counters.unreadMessages).toBe(1);
    const msg = await api().get(`/api/v1/mail/messages/${inbox.body.data.items[0].id}`).set(bearer(t.director.token)).expect(200);
    expect(msg.body.data.text).toBe('Please find the Q1 targets attached.');
    expect(msg.body.data.attachments).toEqual([expect.objectContaining({ index: 0, filename: 'targets.csv' })]);
    const link = await api().post(`/api/v1/mail/messages/${msg.body.data.id}/attachments/0/link`).set(bearer(t.director.token)).expect(200);
    const file = await api()
      .get(link.body.data.url.replace(/^https?:\/\/[^/]+/, ''))
      .expect(200);
    expect(file.text).toContain('B11,62000000');

    // Reply with CC, BCC and an attachment.
    const up = await api()
      .post('/api/v1/files?private=true')
      .set(bearer(t.director.token))
      .attach('file', Buffer.from('%PDF-1.4 plan'), { filename: 'plan.pdf', contentType: 'application/pdf' })
      .expect(201);
    const draft = await api()
      .post('/api/v1/mail/drafts')
      .set(bearer(t.director.token))
      .send({
        to: ['vp.retail@hq.test'],
        cc: ['area1@bank.test'],
        bcc: ['hana@mail.test'],
        subject: 'Re: Q1 deposit targets',
        body: 'Received. Our plan is attached.',
        attachmentIds: [up.body.data.id],
        inReplyTo: '<q1-targets@hq.test>',
      })
      .expect(201);
    const sent = await api().post(`/api/v1/mail/drafts/${draft.body.data.id}/send`).set(bearer(t.director.token)).expect(200);
    expect(sent.body.data.savedToSent).toBe(true);
    const out = received.at(-1)!;
    expect(out.to.sort()).toEqual(['area1@bank.test', 'hana@mail.test', 'vp.retail@hq.test']);
    expect(out.raw).not.toMatch(/^Bcc:/im); // hidden from recipients
    expect(out.raw).toMatch(/^In-Reply-To: <q1-targets@hq.test>/im);
    expect(out.raw).toContain('filename=plan.pdf');
    const sentBox = await api().get('/api/v1/mail/messages?folder=sent&refresh=1').set(bearer(t.director.token)).expect(200);
    expect(sentBox.body.data.items[0].subject).toBe('Re: Q1 deposit targets');
  });

  it('lets the assistant draft for the director, never send or read his inbox', async () => {
    const t = await team();
    await api()
      .put(`/api/v1/platform/banks/${t.bank.bankId}/modules`)
      .set(bearer(t.bank.superToken))
      .send({ modules: { email: true } })
      .expect(200);
    await api()
      .put('/api/v1/mail/account')
      .set(bearer(t.director.token))
      .send({
        emailAddress: 'director@mail.test',
        password: 'Secret2026',
        imapHost: '127.0.0.1',
        imapPort: 1143,
        imapSecure: false,
        smtpHost: '127.0.0.1',
        smtpPort: 2525,
        smtpSecure: false,
      })
      .expect(200);
    const a = await api().get('/api/v1/mail/account').set(bearer(t.assistant.token)).expect(200);
    expect(a.body.data.draftFor).toEqual([expect.objectContaining({ emailAddress: 'director@mail.test', ownerName: 'Director' })]);
    await api().get('/api/v1/mail/messages').set(bearer(t.assistant.token)).expect(403);
    await api().put('/api/v1/mail/account').set(bearer(t.assistant.token)).send({}).expect(403);

    const d = await api()
      .post('/api/v1/mail/drafts')
      .set(bearer(t.assistant.token))
      .send({ accountId: a.body.data.draftFor[0].id, to: ['ceo.office@hq.test'], subject: 'Meeting request', body: 'Dear CEO office, …' })
      .expect(201);
    await api().post(`/api/v1/mail/drafts/${d.body.data.id}/send`).set(bearer(t.assistant.token)).expect(403);
    await api().post(`/api/v1/mail/drafts/${d.body.data.id}/submit`).set(bearer(t.assistant.token)).expect(200);
    const n = await api().get('/api/v1/notifications').set(bearer(t.director.token));
    expect(n.body.items[0].title).toBe('Email to review: Meeting request');
    // Someone else's assistant cannot write from the director's mailbox.
    const other = await newUser(t.bank.adminToken, { roleKey: 'assistant', orgUnitId: t.units.region.id });
    await api().post('/api/v1/mail/drafts').set(bearer(other.token)).send({ accountId: a.body.data.draftFor[0].id, subject: 'x' }).expect(403);

    await api()
      .patch(`/api/v1/mail/drafts/${d.body.data.id}`)
      .set(bearer(t.director.token))
      .send({ body: 'Dear CEO office, may we meet on Monday?' })
      .expect(200);
    const fin = await api().post(`/api/v1/mail/drafts/${d.body.data.id}/send`).set(bearer(t.director.token));
    expect(fin.body.error?.message ?? 'ok').toBe('ok');
    expect(received.at(-1)!.raw).toContain('may we meet on Monday?');
    const back = await api().get('/api/v1/notifications').set(bearer(t.assistant.token));
    expect(back.body.items[0].title).toBe('Sent: Meeting request');
  });
});

describe('partial edits', () => {
  it('change only the fields sent', async () => {
    const t = await team();
    const s = await api().get('/api/v1/branch-settings').set(bearer(t.bank.adminToken)).expect(200);
    const npl = s.body.data.kpis.find((k: any) => k.key === 'npl_ratio');
    const k = await api().patch(`/api/v1/branch-settings/kpis/${npl.id}`).set(bearer(t.bank.adminToken)).send({ label: 'NPL %' }).expect(200);
    expect(k.body.data).toMatchObject({ label: 'NPL %', unit: '%', higherIsBetter: false });

    const f = await api()
      .post('/api/v1/findings')
      .set(bearer(t.director.token))
      .send({ orgUnitId: t.units.b11.id, finding: 'Vault key log missing', dueDate: '2027-01-10', severity: 'high', source: 'regulator' })
      .expect(201);
    const f2 = await api().patch(`/api/v1/findings/${f.body.data.id}`).set(bearer(t.director.token)).send({ dueDate: '2027-01-20' }).expect(200);
    expect(f2.body.data).toMatchObject({ severity: 'high', source: 'regulator', dueDate: '2027-01-20' });

    const task = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Call HQ', dueDate: '2027-01-05', priority: 'high' })
      .expect(201);
    const t2 = await api().patch(`/api/v1/tasks/${task.body.data.id}`).set(bearer(t.director.token)).send({ title: 'Call HQ credit' }).expect(200);
    expect(t2.body.data.priority).toBe('high');
  });
});
