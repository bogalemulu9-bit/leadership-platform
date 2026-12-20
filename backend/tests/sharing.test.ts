import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function team() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const ceo = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Director Abebe' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id, fullName: 'Area Manager Tigist' });
  const asst = await newUser(bank.adminToken, { roleKey: 'assistant', orgUnitId: region.id, fullName: 'Hana Assistant' });
  const gate = await newUser(bank.adminToken, { roleKey: 'reception', orgUnitId: region.id, fullName: 'Guard' });
  return { bank, ceo, am, asst, gate };
}

describe('meeting notes shared with chosen people', () => {
  it('keeps a note private until the owner shares it, to read or to edit', async () => {
    const t = await team();
    const n = (
      await api()
        .post('/api/v1/notes')
        .set(bearer(t.ceo.token))
        .send({
          type: 'meeting',
          title: 'Quarterly review with the CEO',
          source: 'CEO',
          attendees: 'CEO, VP Operations, all regional directors',
          agenda: ['Deposit targets', 'Loan quality'],
          decisions: ['Each area sends a recovery plan by Friday'],
          body: 'Deposits are 92% of plan.',
        })
        .expect(201)
    ).body.data;
    expect(n).toMatchObject({ access: 'owner', source: 'CEO', agenda: ['Deposit targets', 'Loan quality'], sharedWith: 0 });
    // Nobody else can open it, not even the admin.
    await api().get(`/api/v1/notes/${n.id}`).set(bearer(t.am.token)).expect(404);
    await api().get(`/api/v1/notes/${n.id}`).set(bearer(t.bank.adminToken)).expect(403);

    // People to share with: colleagues who use notes (not the gate officer).
    const people = (await api().get('/api/v1/notes/people').set(bearer(t.ceo.token)).expect(200)).body.items.map((p: any) => p.name);
    expect(people).toEqual(expect.arrayContaining(['Area Manager Tigist', 'Hana Assistant']));
    expect(people).not.toContain('Guard');
    await api()
      .put(`/api/v1/notes/${n.id}/shares`)
      .set(bearer(t.ceo.token))
      .send({ people: [{ userId: t.gate.id }] })
      .expect(422);

    const shares = (
      await api()
        .put(`/api/v1/notes/${n.id}/shares`)
        .set(bearer(t.ceo.token))
        .send({
          people: [
            { userId: t.am.id, canEdit: false },
            { userId: t.asst.id, canEdit: true },
          ],
        })
        .expect(200)
    ).body.items;
    expect(shares.map((s: any) => [s.name, s.canEdit])).toEqual([
      ['Area Manager Tigist', false],
      ['Hana Assistant', true],
    ]);
    // They are told, and see it under "Shared with me", with the owner's name.
    const told = (await api().get('/api/v1/notifications').set(bearer(t.am.token)).expect(200)).body.items[0];
    expect(told).toMatchObject({ title: 'Director Abebe shared a meeting note with you', link: `/notes/${n.id}` });
    const shared = (await api().get('/api/v1/notes?scope=shared').set(bearer(t.am.token)).expect(200)).body.items;
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ access: 'view', ownerName: 'Director Abebe', decisions: ['Each area sends a recovery plan by Friday'] });
    expect((await api().get('/api/v1/notes').set(bearer(t.am.token)).expect(200)).body.items).toHaveLength(0);

    // Read-only cannot edit; the editor can add a decision but cannot re-share or delete.
    await api().patch(`/api/v1/notes/${n.id}`).set(bearer(t.am.token)).send({ body: 'x' }).expect(403);
    const ed = (
      await api()
        .patch(`/api/v1/notes/${n.id}`)
        .set(bearer(t.asst.token))
        .send({ decisions: ['Each area sends a recovery plan by Friday', 'HR to fill 3 vacancies'], pinned: true })
        .expect(200)
    ).body.data;
    expect(ed).toMatchObject({ access: 'edit', editedByName: 'Hana Assistant', pinned: false });
    await api().put(`/api/v1/notes/${n.id}/shares`).set(bearer(t.asst.token)).send({ people: [] }).expect(403);
    await api().delete(`/api/v1/notes/${n.id}`).set(bearer(t.asst.token)).expect(404);
    // A decision becomes a task.
    await api().post(`/api/v1/notes/${n.id}/to-task`).set(bearer(t.asst.token)).send({ title: 'HR to fill 3 vacancies', dueDate: '2030-01-10' }).expect(201);
    await api().post(`/api/v1/notes/${n.id}/to-task`).set(bearer(t.am.token)).send({ title: 'x y', dueDate: '2030-01-10' }).expect(403);

    // The owner takes the area manager off; the assistant leaves by themselves.
    await api()
      .put(`/api/v1/notes/${n.id}/shares`)
      .set(bearer(t.ceo.token))
      .send({ people: [{ userId: t.asst.id, canEdit: true }] })
      .expect(200);
    await api().get(`/api/v1/notes/${n.id}`).set(bearer(t.am.token)).expect(404);
    await api().post(`/api/v1/notes/${n.id}/leave`).set(bearer(t.asst.token)).expect(200);
    await api().get(`/api/v1/notes/${n.id}`).set(bearer(t.asst.token)).expect(404);
    // The audit log says it was shared, never what it says.
    const log = (await api().get('/api/v1/admin/audit-log').set(bearer(t.bank.adminToken)).expect(200)).body.items;
    expect(log.some((l: any) => l.action === 'share' && l.entity === 'notes')).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Deposits are 92%|recovery plan/);
  });
});

describe('my own contacts', () => {
  it('keeps personal contacts private, reminds about follow-ups, and can send a copy to a colleague', async () => {
    const t = await team();
    const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const c = (
      await api()
        .post('/api/v1/contacts/mine')
        .set(bearer(t.ceo.token))
        .send({
          name: 'Ato Bekele Mulugeta',
          phone: '0911 223344',
          organisation: 'Sidama Coffee Union',
          title: 'General Manager',
          tags: ['Coffee', 'Exporter'],
          followUpOn: today,
          followUpNote: 'Call about the export loan',
        })
        .expect(201)
    ).body.data;
    expect(c.tags).toEqual(['coffee', 'exporter']);
    await api().post('/api/v1/contacts/mine').set(bearer(t.ceo.token)).send({ name: 'W/ro Hirut', phone: '0922 000000' }).expect(201);
    // Private: the area manager does not see it, and cannot change it.
    expect((await api().get('/api/v1/contacts/mine').set(bearer(t.am.token)).expect(200)).body.items).toHaveLength(0);
    await api().patch(`/api/v1/contacts/mine/${c.id}`).set(bearer(t.am.token)).send({ name: 'Changed' }).expect(404);
    // Search and the follow-up list.
    expect((await api().get('/api/v1/contacts/mine?q=coffee').set(bearer(t.ceo.token)).expect(200)).body.items).toHaveLength(1);
    expect((await api().get(`/api/v1/contacts/mine?due=${today}`).set(bearer(t.ceo.token)).expect(200)).body.items).toHaveLength(1);
    const td = (await api().get('/api/v1/today').set(bearer(t.ceo.token)).expect(200)).body.data;
    expect(td.contactFollowUps).toMatchObject({ count: 1, items: [{ name: 'Ato Bekele Mulugeta', followUpNote: 'Call about the export loan' }] });
    // Send a copy to the area manager: without the private follow-up.
    await api()
      .post(`/api/v1/contacts/mine/${c.id}/send`)
      .set(bearer(t.ceo.token))
      .send({ userIds: [t.am.id] })
      .expect(200);
    const got = (await api().get('/api/v1/contacts/mine').set(bearer(t.am.token)).expect(200)).body.items;
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ name: 'Ato Bekele Mulugeta', organisation: 'Sidama Coffee Union', followUpOn: null, followUpNote: null });
    // Done with the follow-up.
    await api().patch(`/api/v1/contacts/mine/${c.id}`).set(bearer(t.ceo.token)).send({ followUpOn: null }).expect(200);
    expect((await api().get('/api/v1/today').set(bearer(t.ceo.token)).expect(200)).body.data.contactFollowUps.count).toBe(0);
    // The gate officer has no contacts.
    await api().get('/api/v1/contacts/mine').set(bearer(t.gate.token)).expect(403);
  });
});
