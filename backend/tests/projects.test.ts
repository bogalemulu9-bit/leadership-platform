import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const plus = (n: number) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

describe('projects', () => {
  it('runs a project: team, milestones, updates, budget, tasks and health, seen only by those involved and above', async () => {
    const bank = await newBank();
    const region = await newUnit(bank.adminToken, 'South Region');
    const area = await newUnit(bank.adminToken, 'Area 1', region.id);
    const other = await newUnit(bank.adminToken, 'Area 2', region.id);
    const dir = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
    const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
    const ao = await newUser(bank.adminToken, { roleKey: 'area_officer', orgUnitId: area.id, fullName: 'Officer Yonas' });
    const am2 = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: other.id, fullName: 'Area Manager Kebede' });

    const p = (
      await api()
        .post('/api/v1/projects')
        .set(bearer(am.token))
        .send({
          name: 'Digital banking campaign',
          goal: '5,000 new mobile banking users in Area 1',
          startDate: plus(-30),
          endDate: plus(60),
          budget: 200000,
          memberIds: [ao.id],
          milestones: [
            { title: 'Train branch staff', dueDate: plus(-5) },
            { title: 'Market day in Hawassa', dueDate: plus(20) },
          ],
        })
        .expect(201)
    ).body.data;
    // The member was told.
    const n = (await api().get('/api/v1/notifications').set(bearer(ao.token)).expect(200)).body.items[0];
    expect(n.title).toBe('Area Manager Tigist added you to a project: Digital banking campaign');

    // A milestone is late: at risk.
    let d = (await api().get(`/api/v1/projects/${p.id}`).set(bearer(am.token)).expect(200)).body.data;
    expect(d).toMatchObject({ health: 'at_risk', progress: 0, milestones: { done: 0, total: 2 }, can: { manage: true, work: true } });
    expect(d.milestoneList[0]).toMatchObject({ title: 'Train branch staff', late: true });

    // The officer ticks it done and posts an update with money spent; the owner is told.
    await api().patch(`/api/v1/projects/${p.id}/milestones/${d.milestoneList[0].id}`).set(bearer(ao.token)).send({ done: true }).expect(200);
    await api().patch(`/api/v1/projects/${p.id}/milestones/${d.milestoneList[0].id}`).set(bearer(ao.token)).send({ title: 'Renamed' }).expect(403);
    await api().post(`/api/v1/projects/${p.id}/updates`).set(bearer(ao.token)).send({ body: 'Trained 42 staff in 6 branches.', spentAdd: 30000 }).expect(201);
    const on = (await api().get('/api/v1/notifications').set(bearer(am.token)).expect(200)).body.items.map((x: any) => x.title);
    expect(on).toEqual(expect.arrayContaining(['Milestone done: Train branch staff', 'Officer Yonas posted an update: Digital banking campaign']));
    d = (await api().get(`/api/v1/projects/${p.id}`).set(bearer(am.token)).expect(200)).body.data;
    expect(d).toMatchObject({ health: 'on_track', progress: 50, spent: 30000 });

    // A task for the project.
    await api()
      .post(`/api/v1/projects/${p.id}/tasks`)
      .set(bearer(am.token))
      .send({ title: 'Print 2,000 flyers', dueDate: plus(7), assigneeId: ao.id })
      .expect(201);
    d = (await api().get(`/api/v1/projects/${p.id}`).set(bearer(ao.token)).expect(200)).body.data;
    expect(d.tasks).toEqual([expect.objectContaining({ title: 'Print 2,000 flyers', assignee: 'Officer Yonas' })]);
    expect(d.can).toMatchObject({ manage: false, work: true });

    // Who sees it: the director above the owner, the admin; not the other area's manager.
    expect((await api().get('/api/v1/projects').set(bearer(dir.token)).expect(200)).body.items.map((x: any) => x.name)).toEqual(['Digital banking campaign']);
    await api().get(`/api/v1/projects/${p.id}`).set(bearer(dir.token)).expect(200);
    await api().get(`/api/v1/projects/${p.id}`).set(bearer(am2.token)).expect(404);
    expect((await api().get('/api/v1/projects').set(bearer(am2.token)).expect(200)).body.items).toEqual([]);
    await api().patch(`/api/v1/projects/${p.id}`).set(bearer(dir.token)).send({ status: 'done' }).expect(403);
    await api().get('/api/v1/projects').set(bearer(bank.adminToken)).expect(200);

    // Past the end date: late. Done: closed.
    await api()
      .patch(`/api/v1/projects/${p.id}`)
      .set(bearer(am.token))
      .send({ startDate: plus(-60), endDate: plus(-1) })
      .expect(200);
    expect((await api().get(`/api/v1/projects/${p.id}`).set(bearer(am.token)).expect(200)).body.data.health).toBe('late');
    await api()
      .patch(`/api/v1/projects/${p.id}`)
      .set(bearer(am.token))
      .send({ endDate: plus(-90) })
      .expect(422);
    await api().patch(`/api/v1/projects/${p.id}`).set(bearer(am.token)).send({ status: 'done' }).expect(200);
    expect((await api().get('/api/v1/projects?status=open').set(bearer(am.token)).expect(200)).body.items).toEqual([]);
    // Removing the officer from the team: they no longer see it.
    await api().put(`/api/v1/projects/${p.id}/members`).set(bearer(am.token)).send({ members: [] }).expect(200);
    await api().get(`/api/v1/projects/${p.id}`).set(bearer(ao.token)).expect(404);
  });
});
