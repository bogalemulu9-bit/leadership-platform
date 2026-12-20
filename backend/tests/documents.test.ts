import { beforeAll, describe, expect, it } from 'vitest';
import { SUPER, api, bearer, login, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

async function structure() {
  const bank = await newBank();
  const area = await newUnit(bank.adminToken, 'Area 1');
  const branch = await newUnit(bank.adminToken, 'Hawassa Branch', area.id);
  const branch2 = await newUnit(bank.adminToken, 'Dilla Branch', area.id);
  const other = await newUnit(bank.adminToken, 'Area 2');
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: area.id, fullName: 'Area Manager Tigist' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager Hiwot' });
  const bo = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch.id, fullName: 'Officer Yonas' });
  const bo2 = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: branch2.id, fullName: 'Officer Sara' });
  const far = await newUser(bank.adminToken, { roleKey: 'branch_officer', orgUnitId: other.id, fullName: 'Officer Far' });
  return { bank, area, branch, branch2, other, am, bm, bo, bo2, far };
}
const upload = async (token: string, name = 'circular.pdf') =>
  (
    await api()
      .post('/api/v1/files?private=true')
      .set(bearer(token))
      .attach('file', Buffer.from(`%PDF-1.4 ${name}`), { filename: name, contentType: 'application/pdf' })
      .expect(201)
  ).body.data.id as string;
const typeId = async (token: string, name: string) =>
  (await api().get('/api/v1/documents/types').set(bearer(token)).expect(200)).body.items.find((t: any) => t.name === name).id;
const titles = async (token: string) => (await api().get('/api/v1/notifications').set(bearer(token)).expect(200)).body.items.map((n: any) => n.title);

describe('document library', () => {
  it('publishes a circular to an area: readers are told, must confirm, and the head sees who confirmed', async () => {
    const { am, bm, bo, bo2, far, area } = await structure();
    const circular = await typeId(am.token, 'Circular');
    const file = await upload(am.token);
    // A head publishes only to the offices they look after.
    await api().post('/api/v1/documents').set(bearer(am.token)).send({ typeId: circular, title: 'Cash limits', fileId: file, audience: 'all' }).expect(422);
    const d = (
      await api()
        .post('/api/v1/documents')
        .set(bearer(am.token))
        .send({
          typeId: circular,
          title: 'Cash limits for branches',
          fileId: file,
          referenceNo: 'AR/045/2026',
          audience: 'units',
          unitIds: [area.id],
          tags: ['cash', 'vault'],
        })
        .expect(201)
    ).body.data;
    expect(d.status).toBe('draft');
    // A draft is not seen by readers.
    await api().get(`/api/v1/documents/${d.id}`).set(bearer(bo.token)).expect(404);
    const pub = (await api().post(`/api/v1/documents/${d.id}/publish`).set(bearer(am.token)).expect(200)).body.data;
    expect(pub.status).toBe('published');
    expect(await titles(bo.token)).toContain('New document: Cash limits for branches');
    expect(await titles(far.token)).not.toContain('New document: Cash limits for branches');

    // Readers in the area's branches see it and must confirm; others do not see it.
    let today = (await api().get('/api/v1/today').set(bearer(bo.token)).expect(200)).body.data;
    expect(today.documents).toMatchObject({ count: 1 });
    const lib = (await api().get('/api/v1/documents?q=vault').set(bearer(bo2.token)).expect(200)).body.data.items;
    expect(lib.map((x: any) => x.title)).toEqual(['Cash limits for branches']);
    await api().get(`/api/v1/documents/${d.id}`).set(bearer(far.token)).expect(404);
    const seen = (await api().get(`/api/v1/documents/${d.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(seen).toMatchObject({ mustConfirm: true, confirmed: false, can: { confirm: true, edit: false }, audienceText: 'Area 1' });
    const link = (await api().get(`/api/v1/documents/${d.id}/file`).set(bearer(bo.token)).expect(200)).body.data.url;
    await api().get(new URL(link).pathname).expect(200);
    await api().post(`/api/v1/documents/${d.id}/confirm`).set(bearer(bo.token)).expect(200);
    today = (await api().get('/api/v1/today').set(bearer(bo.token)).expect(200)).body.data;
    expect(today.documents.count).toBe(0);

    const head = (await api().get(`/api/v1/documents/${d.id}`).set(bearer(am.token)).expect(200)).body.data;
    expect(head.readers).toMatchObject({ confirmed: 1 });
    expect(head.readers.total).toBeGreaterThanOrEqual(3);
    const who = (await api().get(`/api/v1/documents/${d.id}/readers`).set(bearer(am.token)).expect(200)).body.items;
    expect(who.find((r: any) => r.name === 'Officer Yonas').confirmedAt).toBeTruthy();
    expect(who.find((r: any) => r.name === 'Officer Sara').confirmedAt).toBeNull();
    await api().get(`/api/v1/documents/${d.id}/readers`).set(bearer(bm.token)).expect(403);

    // A new version: readers must confirm again; old versions are for the publisher only.
    const f2 = await upload(am.token, 'v2.pdf');
    const v = (await api().post(`/api/v1/documents/${d.id}/versions`).set(bearer(am.token)).send({ fileId: f2, note: 'Vault limit raised' }).expect(201)).body
      .data;
    expect(v).toEqual({ version: 2, status: 'published' });
    expect(await titles(bo.token)).toContain('New version: Cash limits for branches');
    today = (await api().get('/api/v1/today').set(bearer(bo.token)).expect(200)).body.data;
    expect(today.documents.count).toBe(1);
    await api().get(`/api/v1/documents/${d.id}/file?version=1`).set(bearer(bo.token)).expect(404);
    await api().get(`/api/v1/documents/${d.id}/file?version=1`).set(bearer(am.token)).expect(200);

    // Archive: gone from the library.
    await api().post(`/api/v1/documents/${d.id}/status`).set(bearer(am.token)).send({ status: 'archived' }).expect(200);
    expect((await api().get('/api/v1/documents').set(bearer(bo.token)).expect(200)).body.data.items).toHaveLength(0);
  });

  it('sends a policy for sign-off before it is published', async () => {
    const { bank, am, bo, area } = await structure();
    const policy = await typeId(am.token, 'Policy');
    const file = await upload(am.token);
    const d = (
      await api()
        .post('/api/v1/documents')
        .set(bearer(am.token))
        .send({ typeId: policy, title: 'Area credit procedure', fileId: file, audience: 'units', unitIds: [area.id] })
        .expect(201)
    ).body.data;
    const p = (await api().post(`/api/v1/documents/${d.id}/publish`).set(bearer(am.token)).expect(200)).body.data;
    expect(p.status).toBe('pending');
    const doc = (await api().get(`/api/v1/documents/${d.id}`).set(bearer(am.token)).expect(200)).body.data;
    expect(doc.approvalId).toBeTruthy();
    await api().get(`/api/v1/documents/${d.id}`).set(bearer(bo.token)).expect(404);
    // The area manager has no manager above in this structure: the admin signs off, and sees the document and its file.
    const r = (await api().get(`/api/v1/approvals/${doc.approvalId}`).set(bearer(bank.adminToken)).expect(200)).body.data;
    expect(r.notes[0].text).toBe('Policy · version 1');
    expect(r.source).toEqual({ type: 'document', id: d.id });
    await api().get(`/api/v1/documents/${d.id}/file`).set(bearer(bank.adminToken)).expect(200);
    await api().post(`/api/v1/approvals/${doc.approvalId}/decide`).set(bearer(bank.adminToken)).send({ decision: 'approve' }).expect(200);
    const after = (await api().get(`/api/v1/documents/${d.id}`).set(bearer(bo.token)).expect(200)).body.data;
    expect(after.status).toBe('published');
    expect(await titles(bo.token)).toContain('New document: Area credit procedure');
  });

  it('lets the Super Admin set the kinds of document, sign-off, who publishes, and delete kinds', async () => {
    const { bank, bm, bo, branch } = await structure();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const P = `/api/v1/platform/banks/${bank.bankId}/documents`;
    const s = (await api().get(P).set(bearer(sa)).expect(200)).body.data;
    expect(s.settings).toEqual({ publishBy: 'admin_and_heads', notifyReaders: true });
    expect(s.types.map((t: any) => t.name)).toEqual(expect.arrayContaining(['Policy', 'Circular', 'Form']));
    await api()
      .put(`${P}/types`)
      .set(bearer(sa))
      .send({
        items: [
          ...s.types.map((t: any) =>
            t.name === 'Minutes' ? { ...t, remove: true } : t.name === 'Form' ? { ...t, description: 'Customer and staff forms', mustConfirm: false } : t,
          ),
          { name: 'Land regulation', description: 'Regional land rules', needsSignoff: true, mustConfirm: true, active: true },
        ],
      })
      .expect(200);
    const kinds = (await api().get('/api/v1/documents/types').set(bearer(bo.token)).expect(200)).body.items;
    expect(kinds.map((t: any) => t.name)).toContain('Land regulation');
    expect(kinds.map((t: any) => t.name)).not.toContain('Minutes');
    expect(kinds.find((t: any) => t.name === 'Form').description).toBe('Customer and staff forms');

    // Only the admin publishes now: the branch manager cannot.
    const form = kinds.find((t: any) => t.name === 'Form').id;
    const file = await upload(bm.token);
    await api()
      .post('/api/v1/documents')
      .set(bearer(bm.token))
      .send({ typeId: form, title: 'Account opening form', fileId: file, audience: 'units', unitIds: [branch.id] })
      .expect(201);
    await api().put(`${P}/settings`).set(bearer(sa)).send({ publishBy: 'admin', notifyReaders: false }).expect(200);
    const f2 = await upload(bm.token);
    await api()
      .post('/api/v1/documents')
      .set(bearer(bm.token))
      .send({ typeId: form, title: 'Another form', fileId: f2, audience: 'units', unitIds: [branch.id] })
      .expect(403);
    await api().get('/api/v1/documents/setup').set(bearer(bm.token)).expect(403);
  });
});
