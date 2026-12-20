import { beforeAll, describe, expect, it } from 'vitest';
import { SUPER, api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const area = await newUnit(bank.adminToken, 'Area 1');
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const other = await newUnit(bank.adminToken, 'Dilla Branch', area.id);
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bm2 = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: other.id, fullName: 'Branch Manager Kebede' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  const bo2 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: other.id, fullName: 'Officer Sara' });
  return { bank, am, bm, bm2, bo, bo2 };
}
const topic = async (token: string, name: string) =>
  (await api().get('/api/v1/knowledge/topics').set(bearer(token)).expect(200)).body.items.find((t: any) => t.name === name).id;
const titles = async (token: string) => (await api().get('/api/v1/notifications').set(bearer(token)).expect(200)).body.items.map((n: any) => n.title);

describe('knowledge base', () => {
  it("reviews a staff member's article, publishes it, and lets readers find it and say if it helped", async () => {
    const { bm, bm2, bo, bo2 } = await structure();
    const cards = await topic(bo.token, 'Cards and ATMs');
    const a = (
      await api()
        .post('/api/v1/knowledge')
        .set(bearer(bo.token))
        .send({
          topicId: cards,
          title: 'ATM kept the card: what do I tell the customer?',
          body: 'Take the card number and phone, record a complaint, and the card is returned within 2 working days.',
          tags: ['atm', 'card'],
          send: true,
        })
        .expect(201)
    ).body.data;
    expect(a.status).toBe('review');
    expect(await titles(bm.token)).toContain('Article to review: ATM kept the card: what do I tell the customer?');
    // Not yet in the library; the other branch's manager is not the reviewer.
    expect((await api().get('/api/v1/knowledge').set(bearer(bo2.token)).expect(200)).body.data.items).toHaveLength(0);
    await api().get(`/api/v1/knowledge/${a.id}`).set(bearer(bm2.token)).expect(404);
    const today = (await api().get('/api/v1/today').set(bearer(bm.token)).expect(200)).body.data;
    expect(today.knowledge.count).toBe(1);

    // Sent back, changed, sent again, published.
    await api().post(`/api/v1/knowledge/${a.id}/review`).set(bearer(bm.token)).send({ decision: 'return' }).expect(422);
    await api().post(`/api/v1/knowledge/${a.id}/review`).set(bearer(bm.token)).send({ decision: 'return', comment: 'Add the form number' }).expect(200);
    expect(await titles(bo.token)).toContain('Sent back: ATM kept the card: what do I tell the customer?');
    let d = (await api().get(`/api/v1/knowledge/${a.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'draft', reviewComment: 'Add the form number', can: { edit: true, submit: true } });
    await api()
      .patch(`/api/v1/knowledge/${a.id}`)
      .set(bearer(bo.token))
      .send({ body: `${d.body} Use form CS-07.` })
      .expect(200);
    await api().post(`/api/v1/knowledge/${a.id}/submit`).set(bearer(bo.token)).expect(200);
    await api().post(`/api/v1/knowledge/${a.id}/review`).set(bearer(bm.token)).send({ decision: 'publish' }).expect(200);

    // Everyone in the organisation finds it by words in the text or tags.
    const found = (await api().get('/api/v1/knowledge?q=card%20form').set(bearer(bo2.token)).expect(200)).body.data.items;
    expect(found.map((x: any) => x.id)).toEqual([a.id]);
    expect((await api().get('/api/v1/knowledge?q=loan').set(bearer(bo2.token)).expect(200)).body.data.items).toHaveLength(0);
    d = (await api().get(`/api/v1/knowledge/${a.id}`).set(bearer(bo2.token)).expect(200)).body.data;
    expect(d).toMatchObject({ status: 'published', reviewedBy: 'Branch Manager Hiwot', reviewComment: null, can: { feedback: true, edit: false } });
    await api().get(`/api/v1/knowledge/${a.id}`).set(bearer(bo2.token)).expect(200);
    await api().post(`/api/v1/knowledge/${a.id}/feedback`).set(bearer(bo2.token)).send({ helpful: true }).expect(200);
    await api().post(`/api/v1/knowledge/${a.id}/feedback`).set(bearer(bm2.token)).send({ helpful: false }).expect(200);
    const fb = (await api().post(`/api/v1/knowledge/${a.id}/feedback`).set(bearer(bm2.token)).send({ helpful: true }).expect(200)).body.data;
    expect(fb).toEqual({ helpful: 2, notHelpful: 0 });
    await api().post(`/api/v1/knowledge/${a.id}/feedback`).set(bearer(bo.token)).send({ helpful: true }).expect(404);
    const counted = (await api().get(`/api/v1/knowledge/${a.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(counted.views).toBe(1);
    const topics = (await api().get('/api/v1/knowledge/topics').set(bearer(bo.token)).expect(200)).body.items;
    expect(topics.find((t: any) => t.name === 'Cards and ATMs').articles).toBe(1);

    // A head publishes directly; archive takes it out of the library.
    const cash = await topic(bm.token, 'Cash and vault');
    const h = (
      await api()
        .post('/api/v1/knowledge')
        .set(bearer(bm.token))
        .send({ topicId: cash, kind: 'lesson', title: 'Count the vault twice at month end', body: 'Lesson from the June difference.', send: true })
        .expect(201)
    ).body.data;
    expect(h.status).toBe('published');
    await api().post(`/api/v1/knowledge/${h.id}/status`).set(bearer(bm.token)).send({ status: 'archived' }).expect(200);
    expect((await api().get('/api/v1/knowledge').set(bearer(bo2.token)).expect(200)).body.data.items.map((x: any) => x.id)).not.toContain(h.id);
  });

  it('lets the Super Admin set topics, who writes and whether review is needed', async () => {
    const { bank, bo, bm } = await structure();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const P = `/api/v1/platform/banks/${bank.bankId}/knowledge`;
    const s = (await api().get(P).set(bearer(sa)).expect(200)).body.data;
    expect(s.settings).toEqual({ writeBy: 'everyone', reviewRequired: true });
    await api()
      .put(`${P}/topics`)
      .set(bearer(sa))
      .send({
        items: [
          ...s.topics.map((t: any) => (t.name === 'Staff matters' ? { ...t, remove: true } : t)),
          { name: 'Land administration', description: 'Land files and rules', active: true },
        ],
      })
      .expect(200);
    const names = (await api().get('/api/v1/knowledge/topics').set(bearer(bo.token)).expect(200)).body.items.map((t: any) => t.name);
    expect(names).toContain('Land administration');
    expect(names).not.toContain('Staff matters');
    const land = await topic(bo.token, 'Land administration');

    // No review: staff publish directly. Heads only: staff cannot write.
    await api().put(`${P}/settings`).set(bearer(sa)).send({ writeBy: 'everyone', reviewRequired: false }).expect(200);
    const a = (
      await api()
        .post('/api/v1/knowledge')
        .set(bearer(bo.token))
        .send({ topicId: land, title: 'How long does a land file take?', body: 'About 30 working days.', send: true })
        .expect(201)
    ).body.data;
    expect(a.status).toBe('published');
    await api().put(`${P}/settings`).set(bearer(sa)).send({ writeBy: 'heads', reviewRequired: true }).expect(200);
    await api().post('/api/v1/knowledge').set(bearer(bo.token)).send({ topicId: land, title: 'Another question here', body: 'Some answer text.' }).expect(403);
    await api().post('/api/v1/knowledge').set(bearer(bm.token)).send({ topicId: land, title: 'Another question here', body: 'Some answer text.' }).expect(201);
    await api().get('/api/v1/knowledge/setup').set(bearer(bo.token)).expect(403);
  });
});
