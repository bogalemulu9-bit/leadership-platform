import { reportDueDates } from '@blp/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

const day = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** One bank: region > area 1 > branch 11, area 2 > branch 21, with a director, area manager, branch manager, officer. */
async function team() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const area1 = await newUnit(bank.adminToken, 'Area 1', region.id);
  const area2 = await newUnit(bank.adminToken, 'Area 2', region.id);
  const br11 = await newUnit(bank.adminToken, 'Branch 11', area1.id);
  const br21 = await newUnit(bank.adminToken, 'Branch 21', area2.id);
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director' });
  const am1 = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area1.id, fullName: 'Area Manager 1' });
  const bm11 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: br11.id, fullName: 'Branch Manager 11' });
  const bm21 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: br21.id, fullName: 'Branch Manager 21' });
  const officer = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: br11.id, fullName: 'Officer 11' });
  return { bank, units: { region, area1, area2, br11, br21 }, director, am1, bm11, bm21, officer };
}

describe('tasks', () => {
  it('a director assigns down; the assignee is notified and can report back', async () => {
    const t = await team();
    const created = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Visit branch 11 about deposits', dueDate: day(3), assigneeId: t.bm11.id })
      .expect(201);
    const id = created.body.data.id;

    const received = await api().get('/api/v1/tasks?view=received').set(bearer(t.bm11.token)).expect(200);
    expect(received.body.items.map((x: any) => x.id)).toContain(id);
    const notes = await api().get('/api/v1/notifications').set(bearer(t.bm11.token));
    expect(notes.body.items[0].title).toContain('New task from Director');

    await api().post(`/api/v1/tasks/${id}/status`).set(bearer(t.bm11.token)).send({ status: 'need_help' }).expect(422);
    await api().post(`/api/v1/tasks/${id}/status`).set(bearer(t.bm11.token)).send({ status: 'done', comment: 'Visited, plan agreed' }).expect(200);
    const back = await api().get('/api/v1/notifications').set(bearer(t.director.token));
    expect(back.body.items[0].title).toBe('Branch Manager 11: Done');

    const detail = await api().get(`/api/v1/tasks/${id}`).set(bearer(t.director.token)).expect(200);
    expect(detail.body.data.status).toBe('done');
    expect(detail.body.data.comments[0].body).toBe('Visited, plan agreed');
  });

  it('only assigns inside the downward scope', async () => {
    const t = await team();
    const up = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.bm11.token))
      .send({ title: 'Do my job', dueDate: day(1), assigneeId: t.director.id });
    expect(up.status).toBe(422);
    const sideways = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.am1.token))
      .send({ title: 'Other area', dueDate: day(1), assigneeId: t.bm21.id });
    expect(sideways.status).toBe(422);
    const officer = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.officer.token))
      .send({ title: 'x task', dueDate: day(1), assigneeId: t.bm11.id });
    expect(officer.status).toBe(403);
    const list = await api().get('/api/v1/tasks/assignees').set(bearer(t.am1.token)).expect(200);
    const names = list.body.items.map((x: any) => x.fullName);
    expect(names).toContain('Branch Manager 11');
    expect(names).not.toContain('Branch Manager 21');
    expect(names).not.toContain('Director');
  });

  it('a private to-do is invisible to others, also in other banks', async () => {
    const t = await team();
    const other = await team();
    const mine = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Call the CEO office', dueDate: day(0) })
      .expect(201);
    expect(mine.body.data.isPrivate).toBe(true);
    await api().get(`/api/v1/tasks/${mine.body.data.id}`).set(bearer(t.am1.token)).expect(404);
    await api().get(`/api/v1/tasks/${mine.body.data.id}`).set(bearer(other.director.token)).expect(404);
    const list = await api().get('/api/v1/tasks?view=mine').set(bearer(t.director.token));
    expect(list.body.items).toHaveLength(1);
  });

  it('flags overdue tasks and counts them on Today', async () => {
    const t = await team();
    await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Late report to HQ', dueDate: day(-2) })
      .expect(201);
    const list = await api().get('/api/v1/tasks?view=mine').set(bearer(t.director.token));
    expect(list.body.items[0].overdue).toBe(true);
    const today = await api().get('/api/v1/today').set(bearer(t.director.token)).expect(200);
    expect(today.body.data.counters.overdueTasks).toBe(1);
  });

  it('only the creator edits or deletes', async () => {
    const t = await team();
    const c = await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Check vault', dueDate: day(2), assigneeId: t.bm11.id })
      .expect(201);
    await api()
      .patch(`/api/v1/tasks/${c.body.data.id}`)
      .set(bearer(t.bm11.token))
      .send({ dueDate: day(30) })
      .expect(403);
    await api().delete(`/api/v1/tasks/${c.body.data.id}`).set(bearer(t.bm11.token)).expect(403);
    await api().patch(`/api/v1/tasks/${c.body.data.id}`).set(bearer(t.director.token)).send({ priority: 'high' }).expect(200);
    await api().delete(`/api/v1/tasks/${c.body.data.id}`).set(bearer(t.director.token)).expect(200);
  });

  it('returns MODULE_DISABLED when the Super Admin switches Tasks off', async () => {
    const t = await team();
    await api()
      .put(`/api/v1/platform/banks/${t.bank.bankId}/modules`)
      .set(bearer(t.bank.superToken))
      .send({ modules: { tasks: false } })
      .expect(200);
    const res = await api().get('/api/v1/tasks').set(bearer(t.director.token));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MODULE_DISABLED');
  });
});

describe('appointments and notes', () => {
  it('keeps appointments and notes private to their owner', async () => {
    const t = await team();
    const start = new Date(Date.now() + 3600_000).toISOString();
    const a = await api().post('/api/v1/appointments').set(bearer(t.director.token)).send({ title: 'Doctor', startsAt: start, type: 'personal' }).expect(201);
    await api().get(`/api/v1/appointments/${a.body.data.id}`).set(bearer(t.am1.token)).expect(404);
    const n = await api()
      .post('/api/v1/notes')
      .set(bearer(t.director.token))
      .send({ body: 'Idea: weekend banking pilot', tags: ['Branch11'] })
      .expect(201);
    expect(n.body.data.tags).toEqual(['branch11']);
    await api().get(`/api/v1/notes/${n.body.data.id}`).set(bearer(t.am1.token)).expect(404);
    const search = await api().get('/api/v1/notes?q=weekend').set(bearer(t.director.token));
    expect(search.body.items).toHaveLength(1);
    const byTag = await api().get('/api/v1/notes?tag=branch11').set(bearer(t.director.token));
    expect(byTag.body.items).toHaveLength(1);
  });

  it('lists appointments in a time range and refuses an end before the start', async () => {
    const t = await team();
    const base = Date.now() + 86400_000;
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.am1.token))
      .send({ title: 'Area meeting', startsAt: new Date(base).toISOString(), agenda: ['Deposits', 'Staffing'] })
      .expect(201);
    const bad = await api()
      .post('/api/v1/appointments')
      .set(bearer(t.am1.token))
      .send({ title: 'Bad', startsAt: new Date(base).toISOString(), endsAt: new Date(base - 3600_000).toISOString() });
    expect(bad.status).toBe(422);
    const list = await api()
      .get(`/api/v1/appointments?from=${new Date(base - 3600_000).toISOString()}&to=${new Date(base + 3600_000).toISOString()}`)
      .set(bearer(t.am1.token))
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].agenda).toEqual(['Deposits', 'Staffing']);
  });

  it('turns a meeting note line into a task', async () => {
    const t = await team();
    const appt = await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'Area 1 review', startsAt: new Date().toISOString() })
      .expect(201);
    const note = await api()
      .post('/api/v1/notes')
      .set(bearer(t.director.token))
      .send({ body: 'AM1 to send NPL plan', appointmentId: appt.body.data.id })
      .expect(201);
    expect(note.body.data.type).toBe('meeting');
    const task = await api()
      .post(`/api/v1/notes/${note.body.data.id}/to-task`)
      .set(bearer(t.director.token))
      .send({ title: 'Send NPL plan', dueDate: day(5), assigneeId: t.am1.id })
      .expect(201);
    expect(task.body.data.sourceType).toBe('note');
    const detail = await api().get(`/api/v1/appointments/${appt.body.data.id}`).set(bearer(t.director.token));
    expect(detail.body.data.notes).toHaveLength(1);
  });
});

describe('directives', () => {
  it('is shared upward, visible to its assignee, and tracks linked tasks', async () => {
    const t = await team();
    const d = await api()
      .post('/api/v1/directives')
      .set(bearer(t.am1.token))
      .send({ title: 'Submit Q4 deposit mobilization plan', fromName: 'VP Retail', dueDate: day(7), memoNumber: 'HQ/RB/451' })
      .expect(201);
    const id = d.body.data.id;
    expect(d.body.data.status).toBe('received');
    // Director (above) sees it; the other area's branch manager does not.
    const dirList = await api().get('/api/v1/directives').set(bearer(t.director.token));
    expect(dirList.body.items.map((x: any) => x.id)).toContain(id);
    await api().get(`/api/v1/directives/${id}`).set(bearer(t.bm21.token)).expect(404);
    // Assigning to branch 11 makes it visible there.
    await api().patch(`/api/v1/directives/${id}`).set(bearer(t.am1.token)).send({ assigneeId: t.bm11.id }).expect(200);
    const bmView = await api().get(`/api/v1/directives/${id}`).set(bearer(t.bm11.token)).expect(200);
    expect(bmView.body.data.status).toBe('assigned');
    // Linked task, then all done.
    const task = await api()
      .post(`/api/v1/directives/${id}/tasks`)
      .set(bearer(t.am1.token))
      .send({ title: 'Draft branch 11 numbers', dueDate: day(3), assigneeId: t.bm11.id })
      .expect(201);
    await api().post(`/api/v1/tasks/${task.body.data.id}/status`).set(bearer(t.bm11.token)).send({ status: 'done' }).expect(200);
    const detail = await api().get(`/api/v1/directives/${id}`).set(bearer(t.am1.token));
    expect(detail.body.data.allTasksDone).toBe(true);
    await api().post(`/api/v1/directives/${id}/status`).set(bearer(t.am1.token)).send({ status: 'reported' }).expect(200);
    const open = await api().get('/api/v1/directives?status=open').set(bearer(t.am1.token));
    expect(open.body.items.map((x: any) => x.id)).not.toContain(id);
  });

  it('is not available to branch officers', async () => {
    const t = await team();
    await api().get('/api/v1/directives').set(bearer(t.officer.token)).expect(403);
  });
});

describe('reporting calendar', () => {
  it('works out due dates', () => {
    expect(reportDueDates({ repeat: 'weekly', day: 1, startDate: '2026-12-01' }, '2026-12-14', '2026-12-27')).toEqual(['2026-12-14', '2026-12-21']);
    expect(reportDueDates({ repeat: 'monthly', day: 31, startDate: '2026-01-01' }, '2027-02-01', '2027-03-31')).toEqual(['2027-02-28', '2027-03-31']);
    expect(reportDueDates({ repeat: 'quarterly', day: 10, startDate: '2026-01-01' }, '2027-01-01', '2027-12-31')).toEqual([
      '2027-01-10',
      '2027-04-10',
      '2027-07-10',
      '2027-10-10',
    ]);
    expect(reportDueDates({ repeat: 'once', day: null, startDate: '2027-01-05' }, '2027-01-01', '2027-01-31')).toEqual(['2027-01-05']);
  });

  it('lists due reports, marks one submitted, and refuses a wrong date', async () => {
    const t = await team();
    await api().post('/api/v1/reports/schedules').set(bearer(t.director.token)).send({ name: 'Weekly deposit report', repeat: 'weekly' }).expect(422);
    const s = await api()
      .post('/api/v1/reports/schedules')
      .set(bearer(t.director.token))
      .send({ name: 'Monthly NPL report', repeat: 'monthly', day: 5, startDate: '2026-01-01', recipient: 'Credit Department' })
      .expect(201);
    const due = await api().get('/api/v1/reports/due?from=2027-01-01&to=2027-02-28').set(bearer(t.director.token)).expect(200);
    const dates = due.body.items.filter((x: any) => x.dueDate >= '2027-01-01').map((x: any) => x.dueDate);
    expect(dates).toEqual(['2027-01-05', '2027-02-05']);
    await api().post('/api/v1/reports/submit').set(bearer(t.director.token)).send({ scheduleId: s.body.data.id, dueDate: '2027-01-06' }).expect(422);
    await api().post('/api/v1/reports/submit').set(bearer(t.director.token)).send({ scheduleId: s.body.data.id, dueDate: '2027-01-05' }).expect(200);
    const after = await api().get('/api/v1/reports/due?from=2027-01-01&to=2027-01-31').set(bearer(t.director.token));
    expect(after.body.items.find((x: any) => x.dueDate === '2027-01-05').status).toBe('submitted');
    await api()
      .get('/api/v1/reports/schedules')
      .set(bearer(t.am1.token))
      .expect(200)
      .then((r) => expect(r.body.items).toHaveLength(0));
  });
});

describe('Head Office contacts', () => {
  it('shares contacts across the bank only', async () => {
    const t = await team();
    const other = await team();
    await api()
      .post('/api/v1/contacts')
      .set(bearer(t.director.token))
      .send({ name: 'VP Retail Office', phone: '+251 11 000 0000', department: 'Retail' })
      .expect(201);
    await api().post('/api/v1/contacts').set(bearer(t.director.token)).send({ name: 'Bad', phone: 'call me' }).expect(422);
    const mine = await api().get('/api/v1/contacts?q=retail').set(bearer(t.am1.token)).expect(200);
    expect(mine.body.items).toHaveLength(1);
    const theirs = await api().get('/api/v1/contacts').set(bearer(other.director.token)).expect(200);
    expect(theirs.body.items).toHaveLength(0);
  });
});
