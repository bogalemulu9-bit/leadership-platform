import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { http } from '../src/integrations/http';
import { runJobsOnce } from '../src/lib/jobs';
import { sendDueReminders, sendMorningSummaries } from '../src/modules/push/push.service';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);
const realFetch = http.fetch;
afterAll(() => {
  http.fetch = realFetch;
});
const runAll = async () => {
  while ((await runJobsOnce()) > 0);
};

/** Fake Expo push service. `dead` tokens answer DeviceNotRegistered. */
function fakeExpo(dead: string[] = []) {
  const sent: any[] = [];
  http.fetch = async (url: string, init?: RequestInit) => {
    const msgs = JSON.parse(String(init?.body ?? '[]'));
    if (url.includes('exp.host')) sent.push(...msgs);
    return new Response(
      JSON.stringify({
        data: msgs.map((m: any) => (dead.includes(m.to) ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' })),
      }),
      { status: 200 },
    );
  };
  return sent;
}

async function people() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'Region');
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id, fullName: 'Area Manager' });
  return { bank, region, director, am };
}
const token = (s: string) => `ExponentPushToken[${s}${Math.random().toString(36).slice(2, 8)}]`;

describe('push notifications', () => {
  it('pushes every notification to the person’s phones and forgets uninstalled ones', async () => {
    const t = await people();
    const phone = token('a');
    const old = token('b');
    for (const pushToken of [phone, old]) await api().post('/api/v1/me/devices').set(bearer(t.am.token)).send({ platform: 'android', pushToken }).expect(200);
    const sent = fakeExpo([old]);
    await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Send the Q1 deposit plan', dueDate: '2027-01-05', assigneeId: t.am.id })
      .expect(201);
    await runAll();
    expect(sent.map((m) => m.to).sort()).toEqual([phone, old].sort());
    expect(`${sent[0].title} ${sent[0].body}`).toContain('Send the Q1 deposit plan');
    expect(sent[0]).toMatchObject({ sound: 'default', channelId: 'default', priority: 'high' });
    expect(sent[0].data.link).toMatch(/^\/tasks\//);
    const left = await api().get('/api/v1/me/devices').set(bearer(t.am.token)).expect(200);
    expect(left.body.items).toHaveLength(1);
  });

  it('respects push off and quiet hours, and stops after sign-out', async () => {
    const t = await people();
    const phone = token('c');
    await api().post('/api/v1/me/devices').set(bearer(t.am.token)).send({ platform: 'android', pushToken: phone }).expect(200);
    const sent = fakeExpo();
    await api()
      .patch('/api/v1/me/settings')
      .set(bearer(t.am.token))
      .send({ notificationPrefs: { push: false } })
      .expect(200);
    await api().post('/api/v1/tasks').set(bearer(t.director.token)).send({ title: 'Task A', dueDate: '2027-01-05', assigneeId: t.am.id }).expect(201);
    await runAll();
    expect(sent).toHaveLength(0);

    // Quiet hours: put the bank in a time zone where it is now 23:00.
    const zone = `Etc/GMT${23 - new Date().getUTCHours() > 12 ? '+' + (24 - (23 - new Date().getUTCHours())) : '-' + (23 - new Date().getUTCHours())}`.replace(
      'GMT-0',
      'GMT',
    );
    await withCtx(systemCtx, (trx) => trx('banks').where('id', t.bank.bankId).update({ timezone: zone }));
    await api()
      .patch('/api/v1/me/settings')
      .set(bearer(t.am.token))
      .send({ notificationPrefs: { push: true, quietHours: true } })
      .expect(200);
    await api().post('/api/v1/tasks').set(bearer(t.director.token)).send({ title: 'Task B', dueDate: '2027-01-05', assigneeId: t.am.id }).expect(201);
    await runAll();
    expect(sent).toHaveLength(0);
    const inApp = await api().get('/api/v1/notifications').set(bearer(t.am.token));
    expect(JSON.stringify(inApp.body.items[0])).toContain('Task B'); // still in the app

    await api()
      .patch('/api/v1/me/settings')
      .set(bearer(t.am.token))
      .send({ notificationPrefs: { push: true, quietHours: false } })
      .expect(200);
    await api().post('/api/v1/me/devices/remove').set(bearer(t.am.token)).send({ pushToken: phone }).expect(200);
    await api().post('/api/v1/tasks').set(bearer(t.director.token)).send({ title: 'Task C', dueDate: '2027-01-05', assigneeId: t.am.id }).expect(201);
    await runAll();
    expect(sent).toHaveLength(0);
  });

  it('reminds before appointments once, and sends one morning summary', async () => {
    const t = await people();
    const phone = token('d');
    await api().post('/api/v1/me/devices').set(bearer(t.director.token)).send({ platform: 'android', pushToken: phone }).expect(200);
    const sent = fakeExpo();
    const starts = new Date(Date.now() + 20 * 60000).toISOString();
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'Meeting with Area 1', startsAt: starts, place: 'Hawassa office', reminderMinutes: 30 })
      .expect(201);
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'Later meeting', startsAt: new Date(Date.now() + 3 * 3600000).toISOString(), reminderMinutes: 30 })
      .expect(201);
    await sendDueReminders();
    await sendDueReminders();
    await runAll();
    expect(sent.map((m) => m.title)).toEqual([expect.stringMatching(/^In (19|20) min: Meeting with Area 1$/)]);
    expect(sent[0].body).toContain('Hawassa office');

    sent.length = 0;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
    await withCtx(systemCtx, (trx) => trx('banks').where('id', t.bank.bankId).update({ timezone: 'Africa/Addis_Ababa' }));
    await api().post('/api/v1/tasks').set(bearer(t.director.token)).send({ title: 'Due today', dueDate: today }).expect(201);
    const eight = new Date(`${today}T05:00:00Z`); // 08:00 in Addis Ababa
    await sendMorningSummaries(eight);
    await sendMorningSummaries(eight);
    await runAll();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'Good morning. Today:', data: { link: '/today' } });
    expect(sent[0].body).toContain('1 task due');
    await sendMorningSummaries(new Date(`${today}T03:00:00Z`)); // 06:00: too early, nothing
  });
});

describe('language', () => {
  it('saves Amharic and sends the reminder in Amharic', async () => {
    const t = await people();
    await api().patch('/api/v1/me/settings').set(bearer(t.director.token)).send({ language: 'am' }).expect(200);
    expect((await api().get('/api/v1/me').set(bearer(t.director.token))).body.data.settings.language).toBe('am');
    await api().patch('/api/v1/me/settings').set(bearer(t.director.token)).send({ language: 'fr' }).expect(422);
    await api().patch('/api/v1/me/settings').set(bearer(t.director.token)).send({ calendar: 'ethiopian' }).expect(200);
    const s = (await api().get('/api/v1/me').set(bearer(t.director.token))).body.data.settings;
    expect(s).toMatchObject({ language: 'am', calendar: 'ethiopian' });
    await api().patch('/api/v1/me/settings').set(bearer(t.director.token)).send({ calendar: 'julian' }).expect(422);
    await api()
      .post('/api/v1/me/devices')
      .set(bearer(t.director.token))
      .send({ platform: 'android', pushToken: token('e') })
      .expect(200);
    const sent = fakeExpo();
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'የአካባቢ ስብሰባ', startsAt: new Date(Date.now() + 10 * 60000).toISOString(), reminderMinutes: 15 })
      .expect(201);
    await sendDueReminders();
    await runAll();
    expect(sent[0].title).toMatch(/^በ(9|10) ደቂቃ፡ የአካባቢ ስብሰባ$/);
  });
});
