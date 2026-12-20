import { beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { testOutbox } from '../src/integrations/sms';
import { runJobsOnce } from '../src/lib/jobs';
import { purgeOldVisitors } from '../src/modules/visitors/visitors.model';
import { api, bearer, login, newBank, newUnit, newUser, setup, SUPER } from './helpers';

beforeAll(setup);
const runAll = async () => {
  while ((await runJobsOnce()) > 0);
};

/** A region with a director (who has an assistant), a branch with its manager, and a gate officer at each. */
async function office() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const area = await newUnit(bank.adminToken, 'Area 1', region.id);
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const other = await newUnit(bank.adminToken, 'Other Region');
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Manager Sara' });
  const otherBm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: other.id, fullName: 'Far Manager' });
  const assistant = await newUser(bank.adminToken, { roleKey: 'assistant', orgUnitId: region.id, fullName: 'Hana Assistant' });
  const gate = await newUser(bank.adminToken, { roleKey: 'reception', orgUnitId: region.id, fullName: 'Guard Kebede' });
  const branchGate = await newUser(bank.adminToken, { roleKey: 'reception', orgUnitId: branch.id, fullName: 'Branch Guard' });
  await api()
    .put(`/api/v1/admin/users/${director.id}/assistants`)
    .set(bearer(bank.adminToken))
    .send({ assistantIds: [assistant.id] })
    .expect(200);
  await api().put('/api/v1/connections/sms').set(bearer(bank.adminToken)).send({ provider: 'test' }).expect(200);
  return { bank, units: { region, branch }, director, bm, otherBm, assistant, gate, branchGate };
}

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

describe('visitors and reception', () => {
  it('gives the gate officer only the gate: today’s visitor appointments, no calendar or notes', async () => {
    const o = await office();
    await api().get('/api/v1/appointments').set(bearer(o.gate.token)).expect(403);
    await api().get('/api/v1/notes').set(bearer(o.gate.token)).expect(403);
    await api().get('/api/v1/visitors/queue').set(bearer(o.gate.token)).expect(403);
    // Hosts at the regional gate: everyone who receives visitors in the region; not the other region.
    const hosts = (await api().get('/api/v1/visitors/hosts').set(bearer(o.gate.token)).expect(200)).body.items;
    expect(hosts.map((h: any) => h.name).sort()).toEqual(['Director Abebe', 'Manager Sara']);
    // The branch gate only sees its branch.
    const bh = (await api().get('/api/v1/visitors/hosts').set(bearer(o.branchGate.token)).expect(200)).body.items;
    expect(bh.map((h: any) => h.name)).toEqual(['Manager Sara']);
    // The director's personal appointment never shows at the gate.
    await api()
      .post('/api/v1/appointments')
      .set(bearer(o.director.token))
      .send({ title: 'Doctor', type: 'personal', startsAt: inMinutes(60) })
      .expect(201);
    const g = (await api().get('/api/v1/visitors/gate').set(bearer(o.gate.token)).expect(200)).body.data;
    expect(g.appointments).toEqual([]);
    const meta = (await api().get('/api/v1/visitors/meta').set(bearer(o.gate.token)).expect(200)).body.data;
    expect(meta).toMatchObject({ canBook: false, handlesHosts: false });
    expect(meta.caseTypes.map((c: any) => c.name)).toContain('Loan request');
  });

  it('assistant books an appointment, the visitor gets the SMS, the gate checks them in and the queue moves', async () => {
    const o = await office();
    // Reception cannot book by default.
    const appt = { hostId: o.director.id, visitorName: 'Almaz Tesfaye', visitorPhone: '0911 22 33 44', subject: 'Loan request', startsAt: inMinutes(30) };
    await api().post('/api/v1/visitors/appointments').set(bearer(o.gate.token)).send(appt).expect(403);
    await api()
      .post('/api/v1/visitors/appointments')
      .set(bearer(o.assistant.token))
      .send({ ...appt, hostId: o.bm.id })
      .expect(403);
    const before = testOutbox.length;
    const b = await api().post('/api/v1/visitors/appointments').set(bearer(o.assistant.token)).send(appt).expect(201);
    expect(b.body.data.smsSent).toBe(true);
    await runAll();
    const sms = testOutbox.slice(before).find((m) => m.to === '+251911223344');
    // Amharic by default (the organisation can choose English or both).
    expect(sms?.text).toMatch(/ውድ Almaz Tesfaye፣ ከRegional Director \(South Region\) ጋር/);
    expect(sms?.text).toMatch(/ጉዳይ፦ Loan request/);
    // It is in the director's own calendar.
    const cal = (
      await api()
        .get('/api/v1/appointments')
        .query({ from: inMinutes(-60), to: inMinutes(120) })
        .set(bearer(o.director.token))
        .expect(200)
    ).body;
    expect((cal.items ?? cal.data).some((a: any) => a.visitorName === 'Almaz Tesfaye')).toBe(true);

    // The gate sees it (without the subject) and registers the visitor with the number in another form.
    const g = (await api().get('/api/v1/visitors/gate').set(bearer(o.gate.token)).expect(200)).body.data;
    expect(g.appointments).toHaveLength(1);
    expect(g.appointments[0]).toMatchObject({ visitorName: 'Almaz Tesfaye', hostName: 'Director Abebe', arrived: false });
    expect(g.appointments[0].subject).toBeUndefined();
    await api().post('/api/v1/visitors').set(bearer(o.gate.token)).send({ name: 'Almaz', phone: '+251911223344', hostId: o.director.id }).expect(422); // must tell the visitor
    const r = await api()
      .post('/api/v1/visitors')
      .set(bearer(o.gate.token))
      .send({ name: 'Almaz Tesfaye', phone: '+251 911 223344', hostId: o.director.id, told: true })
      .expect(201);
    expect(r.body.data).toMatchObject({ status: 'queued', queueNo: 1 });

    // A walk-in waits for the assistant.
    const w = await api()
      .post('/api/v1/visitors')
      .set(bearer(o.gate.token))
      .send({ name: 'Dawit Bekele', phone: '0922000111', hostId: o.director.id, purpose: 'Complaint about a transfer', told: true })
      .expect(201);
    expect(w.body.data).toMatchObject({ status: 'waiting', queueNo: null });
    // The gate cannot register for a leader outside its part of the structure.
    await api().post('/api/v1/visitors').set(bearer(o.gate.token)).send({ name: 'X Y', phone: '0911000000', hostId: o.otherBm.id, told: true }).expect(422);

    // The assistant was told, and sees the queue.
    const n = (await api().get('/api/v1/notifications').set(bearer(o.assistant.token)).expect(200)).body.items;
    expect(n.map((x: any) => x.title)).toEqual(expect.arrayContaining([expect.stringMatching(/visitor is here: Almaz Tesfaye/), 'New visitor: Dawit Bekele']));
    const q = (await api().get('/api/v1/visitors/queue').set(bearer(o.assistant.token)).expect(200)).body.data;
    expect(q.visits.map((v: any) => [v.name, v.status])).toEqual([
      ['Almaz Tesfaye', 'queued'],
      ['Dawit Bekele', 'waiting'],
    ]);
    expect(q.appointments[0]).toMatchObject({ arrived: true, subject: 'Loan request' });

    // Accept the walk-in: number 2. Call Almaz in: the gate is told.
    const acc = await api().post(`/api/v1/visitors/${w.body.data.id}/accept`).set(bearer(o.assistant.token)).expect(200);
    expect(acc.body.data.queueNo).toBe(2);
    await api().post(`/api/v1/visitors/${w.body.data.id}/accept`).set(bearer(o.assistant.token)).expect(409);
    await api().post(`/api/v1/visitors/${r.body.data.id}/call`).set(bearer(o.assistant.token)).expect(200);
    const gn = (await api().get('/api/v1/notifications').set(bearer(o.gate.token)).expect(200)).body.items;
    expect(gn[0].title).toBe('Send Almaz Tesfaye in');

    // The leader sees them on Today, serves Almaz and keeps a private note.
    const today = (await api().get('/api/v1/today').set(bearer(o.director.token)).expect(200)).body.data;
    expect(today.visitors).toMatchObject({ waiting: 2, served: 0, total: 2 });
    expect(today.visitors.next).toMatchObject({ name: 'Almaz Tesfaye', queueNo: 1 });
    await api().post(`/api/v1/visitors/${r.body.data.id}/start`).set(bearer(o.director.token)).expect(200);
    await api().post(`/api/v1/visitors/${r.body.data.id}/done`).set(bearer(o.director.token)).send({ note: 'Bring the business plan next time' }).expect(200);
    // The note is the leader's alone.
    const dq = (await api().get('/api/v1/visitors/queue').set(bearer(o.director.token)).expect(200)).body.data;
    expect(dq.visits.find((v: any) => v.id === r.body.data.id).note).toBe('Bring the business plan next time');
    const aq = (await api().get('/api/v1/visitors/queue').set(bearer(o.assistant.token)).expect(200)).body.data;
    expect(aq.visits.find((v: any) => v.id === r.body.data.id).note).toBeUndefined();
    await api().patch(`/api/v1/visitors/${r.body.data.id}/note`).set(bearer(o.assistant.token)).send({ note: 'x' }).expect(403);

    // Dawit is sent to the branch manager instead; Sara's handlers (herself) are told.
    const red = await api()
      .post(`/api/v1/visitors/${w.body.data.id}/redirect`)
      .set(bearer(o.assistant.token))
      .send({ hostId: o.bm.id, reason: 'Branch matter' })
      .expect(200);
    const sq = (await api().get('/api/v1/visitors/queue').set(bearer(o.bm.token)).expect(200)).body.data;
    expect(sq.visits).toHaveLength(1);
    expect(sq.visits[0]).toMatchObject({ id: red.body.data.newVisitId, name: 'Dawit Bekele', status: 'waiting' });
    // Sara gives Dawit another date: an appointment in her calendar and an SMS.
    const out = testOutbox.length;
    await api()
      .post(`/api/v1/visitors/${red.body.data.newVisitId}/reschedule`)
      .set(bearer(o.bm.token))
      .send({ startsAt: inMinutes(60 * 24) })
      .expect(200);
    await runAll();
    expect(testOutbox.slice(out).some((m) => m.to === '+251922000111' && /ከBranch Manager \(Hawassa Branch\)/.test(m.text))).toBe(true);

    // History by phone number.
    const h = (await api().get('/api/v1/visitors/history').query({ phone: '0922 000 111' }).set(bearer(o.bm.token)).expect(200)).body.items;
    expect(h.map((v: any) => v.status)).toEqual(['rescheduled']);

    // The gate marks Almaz as left.
    await api().post(`/api/v1/visitors/${r.body.data.id}/left`).set(bearer(o.gate.token)).expect(200);
  });

  it('reports how many people each leader served, and removes names after the retention period', async () => {
    const o = await office();
    const reg = (name: string, phone: string) =>
      api().post('/api/v1/visitors').set(bearer(o.gate.token)).send({ name, phone, hostId: o.director.id, told: true }).expect(201);
    const a = (await reg('Visitor One', '0911000001')).body.data.id;
    const b = (await reg('Visitor Two', '0911000002')).body.data.id;
    const c = (await reg('Visitor Three', '0911000003')).body.data.id;
    await api().post(`/api/v1/visitors/${a}/accept`).set(bearer(o.assistant.token)).expect(200);
    await api().post(`/api/v1/visitors/${a}/done`).set(bearer(o.assistant.token)).send({}).expect(200);
    await api().post(`/api/v1/visitors/${b}/decline`).set(bearer(o.assistant.token)).send({ reason: 'Not our office' }).expect(200);
    await api().post(`/api/v1/visitors/${c}/left`).set(bearer(o.gate.token)).expect(200);

    const day = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const rep = (await api().get('/api/v1/visitors/report').query({ from, to }).set(bearer(o.director.token)).expect(200)).body.data;
    const d = rep.leaders.find((l: any) => l.name === 'Director Abebe');
    expect(d).toMatchObject({ registered: 3, served: 1, declined: 1, left: 1, walkIn: 3 });
    expect(JSON.stringify(rep)).not.toMatch(/Visitor One/);
    // The branch manager sees only their own figures; the admin sees everyone.
    const bmRep = (await api().get('/api/v1/visitors/report').query({ from, to }).set(bearer(o.bm.token)).expect(200)).body.data;
    expect(bmRep.leaders.map((l: any) => l.name)).toEqual(['Manager Sara']);
    const adm = (await api().get('/api/v1/visitors/report').query({ from, to }).set(bearer(o.bank.adminToken)).expect(200)).body.data;
    expect(adm.leaders.map((l: any) => l.name).sort()).toEqual(['Director Abebe', 'Far Manager', 'Manager Sara']);
    await api().get('/api/v1/visitors/report').query({ from, to }).set(bearer(o.gate.token)).expect(403);

    // 100 days later the names and phones are gone; the counts remain.
    await withCtx(systemCtx, (trx) => trx('visitor_visits').where('bank_id', o.bank.bankId).update({ visit_date: '2025-01-01' }));
    await purgeOldVisitors();
    const rows = await withCtx(systemCtx, (trx) => trx('visitor_visits').where('bank_id', o.bank.bankId));
    expect(rows.every((r: any) => r.name === null && r.phone === null && r.anonymisedAt)).toBe(true);
    expect(day).toBeTruthy();
  });

  it('lets the Super Admin set each organisation’s rules: reception may book, SMS wording, case types', async () => {
    const o = await office();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const base = `/api/v1/platform/banks/${o.bank.bankId}/visitor-settings`;
    await api().get(base).set(bearer(o.bank.adminToken)).expect(403);
    const s = (await api().get(base).set(bearer(sa)).expect(200)).body.data;
    expect(s).toMatchObject({ receptionCanBook: false, smsAppointment: true, smsLanguage: 'am', retentionDays: 90 });
    const loan = s.caseTypes.find((c: any) => c.name === 'Loan request');
    const saved = (
      await api()
        .put(base)
        .set(bearer(sa))
        .send({
          receptionCanBook: true,
          smsLanguage: 'en',
          smsTemplateEn: '{org}: {name}, see the {position} on {date} at {time}.',
          caseTypes: [{ id: loan.id, name: 'Credit request' }, { name: 'Land complaint' }],
        })
        .expect(200)
    ).body.data;
    expect(saved.caseTypes.filter((c: any) => c.active).map((c: any) => c.name)).toEqual(['Credit request', 'Land complaint']);
    // Now reception can book, and the visitor gets the organisation's own English wording.
    const out = testOutbox.length;
    await api()
      .post('/api/v1/visitors/appointments')
      .set(bearer(o.gate.token))
      .send({ hostId: o.bm.id, visitorName: 'Meron', visitorPhone: '0933444555', subject: 'Account', startsAt: inMinutes(90) })
      .expect(201);
    await runAll();
    const m = testOutbox.slice(out).find((x) => x.to === '+251933444555');
    expect(m?.text).toMatch(/: Meron, see the Branch Manager on/);
    expect(m?.text).not.toMatch(/ቀጠሮ/);
    // The organisation admin can change the same settings; it is recorded in the audit log.
    await api().put('/api/v1/visitors/settings').set(bearer(o.bank.adminToken)).send({ retentionDays: 10 }).expect(422);
    await api().put('/api/v1/visitors/settings').set(bearer(o.bank.adminToken)).send({ retentionDays: 60 }).expect(200);
    const log = (await api().get('/api/v1/admin/audit-log').set(bearer(o.bank.adminToken)).expect(200)).body.items;
    expect(log.some((l: any) => l.entity === 'visitor_settings')).toBe(true);
  });
});
