import { ethiopianDateText, formatMemoNumber, toEthiopian } from '@blp/shared';
import { PNG } from 'pngjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

/** A photo-like signature: light grey paper with a dark stroke. */
function signaturePng() {
  const w = 300,
    h = 120;
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const ink = Math.abs(y - (60 + Math.sin(x / 15) * 30)) < 3 && x > 30 && x < 270;
      const v = ink ? 30 : 225 - Math.floor(x / 30);
      p.data[i] = v;
      p.data[i + 1] = v;
      p.data[i + 2] = ink ? 90 : v;
      p.data[i + 3] = 255;
    }
  return PNG.sync.write(p);
}

const pdfOf = async (url: string) => {
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  const res = await api()
    .get(path)
    .buffer(true)
    .parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  return res;
};

const letter = { recipientName: 'Ato Dawit Bekele', subject: 'Request for two new ATMs', body: 'South Region requests two ATMs for Hawassa.\n\nThank you.' };

async function team() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const branch = await newUnit(bank.adminToken, 'Branch 1', region.id);
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Abebe Director' });
  const assistant = await newUser(bank.adminToken, { roleKey: 'assistant', orgUnitId: region.id, fullName: 'Hana Assistant' });
  const bm = await newUser(bank.adminToken, { roleKey: 'branch_manager', orgUnitId: branch.id, fullName: 'Branch Manager' });
  await api()
    .put(`/api/v1/admin/users/${director.id}/assistants`)
    .set(bearer(bank.adminToken))
    .send({ assistantIds: [assistant.id] })
    .expect(200);
  return { bank, region, branch, director, assistant, bm };
}

async function readySigner(u: { token: string; password: string }, prefix = 'AB/SR') {
  await api().put('/api/v1/letters/profile').set(bearer(u.token)).send({ memoPrefix: prefix, titleOnLetter: 'Regional Director' }).expect(200);
  await api()
    .post('/api/v1/letters/profile/images/signature')
    .set(bearer(u.token))
    .attach('file', signaturePng(), { filename: 'sig.png', contentType: 'image/png' })
    .expect(201);
  await api().post('/api/v1/auth/pin').set(bearer(u.token)).send({ password: u.password, pin: '482915' }).expect(200);
}
const stepUp = async (token: string) =>
  (await api().post('/api/v1/auth/verify-pin').set(bearer(token)).send({ pin: '482915' }).expect(200)).body.data.stepUpToken;

describe('letter rules', () => {
  it('converts to the Ethiopian calendar and builds memo numbers', () => {
    expect(toEthiopian('2026-12-15')).toEqual({ year: 2019, month: 4, day: 6 });
    expect(toEthiopian('2026-09-11')).toEqual({ year: 2019, month: 1, day: 1 });
    expect(toEthiopian('2027-09-11')).toEqual({ year: 2019, month: 13, day: 6 });
    expect(ethiopianDateText('2026-12-15')).toBe('ታኅሣሥ 6 ቀን 2019 ዓ.ም');
    expect(formatMemoNumber('{PREFIX}/{SEQ}/{YEAR}', { prefix: 'AB/SR', seq: 7, year: 2026, eyear: 2019 })).toBe('AB/SR/007/2026');
    expect(formatMemoNumber('{PREFIX}/{SEQ}/{EYEAR}', { prefix: '', seq: 12, year: 2026, eyear: 2019 })).toBe('012/2019');
  });
});

describe('signer profile', () => {
  it('cleans the signature photo, keeps it private, and validates the memo format', async () => {
    const t = await team();
    const empty = await api().get('/api/v1/letters/profile').set(bearer(t.director.token)).expect(200);
    expect(empty.body.data.hasSignature).toBe(false);
    expect(empty.body.data.defaults.title).toBe('Regional Director, South Region');

    await api()
      .post('/api/v1/letters/profile/images/signature')
      .set(bearer(t.director.token))
      .attach('file', signaturePng(), { filename: 's.png', contentType: 'image/png' })
      .expect(201);
    const img = await api()
      .get('/api/v1/letters/profile/images/signature')
      .set(bearer(t.director.token))
      .buffer(true)
      .parse((r, cb) => {
        const c: Buffer[] = [];
        r.on('data', (x: Buffer) => c.push(x));
        r.on('end', () => cb(null, Buffer.concat(c)));
      });
    const png = PNG.sync.read(img.body as Buffer);
    expect(png.data[3]).toBe(0); // paper corner is now transparent
    expect(png.width).toBeLessThan(300); // cropped to the ink

    // Nobody else can fetch it: the route only serves your own.
    await api().get('/api/v1/letters/profile/images/signature').set(bearer(t.bm.token)).expect(404);
    // Assistants do not sign, so they have no signer profile.
    await api().get('/api/v1/letters/profile').set(bearer(t.assistant.token)).expect(403);

    const bad = await api().put('/api/v1/letters/profile').set(bearer(t.director.token)).send({ memoFormat: '{PREFIX}/{YEAR}' });
    expect(bad.status).toBe(422);
    const next = await api().put('/api/v1/letters/profile').set(bearer(t.director.token)).send({ memoPrefix: 'SR', nextNumber: 41 }).expect(200);
    expect(next.body.data.nextMemoNumber).toBe(`SR/041/${new Date().getFullYear()}`);
  });
});

describe('own letters', () => {
  it('signs with PIN, numbers in order, locks the letter, and produces a PDF', async () => {
    const t = await team();
    const a = await api().post('/api/v1/letters').set(bearer(t.director.token)).send(letter).expect(201);
    // No signature yet -> clear error, no number used
    await api().post('/api/v1/auth/pin').set(bearer(t.director.token)).send({ password: t.director.password, pin: '482915' }).expect(200);
    const noSig = await api()
      .post(`/api/v1/letters/${a.body.data.id}/sign`)
      .set(bearer(t.director.token))
      .send({ stepUpToken: await stepUp(t.director.token) });
    expect(noSig.status).toBe(422);
    expect(noSig.body.error.fields.signature).toBeTruthy();

    await readySigner(t.director);
    // Without PIN confirmation
    await api().post(`/api/v1/letters/${a.body.data.id}/sign`).set(bearer(t.director.token)).send({}).expect(403);
    const s1 = await api()
      .post(`/api/v1/letters/${a.body.data.id}/sign`)
      .set(bearer(t.director.token))
      .send({ stepUpToken: await stepUp(t.director.token) })
      .expect(200);
    const year = new Date().getFullYear();
    expect(s1.body.data.memoNumber).toBe(`AB/SR/001/${year}`);
    expect(s1.body.data.verifyCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(s1.body.data.signerTitle).toBe('Regional Director');

    const b = await api()
      .post('/api/v1/letters')
      .set(bearer(t.director.token))
      .send({ ...letter, language: 'am', subject: 'የኤቲኤም ጥያቄ', body: 'የደቡብ ሪጅን ሁለት ኤቲኤም ይጠይቃል።' })
      .expect(201);
    const s2 = await api()
      .post(`/api/v1/letters/${b.body.data.id}/sign`)
      .set(bearer(t.director.token))
      .send({ stepUpToken: await stepUp(t.director.token) })
      .expect(200);
    expect(s2.body.data.memoNumber).toBe(`AB/SR/002/${year}`);

    await api().patch(`/api/v1/letters/${a.body.data.id}`).set(bearer(t.director.token)).send({ subject: 'Changed after signing' }).expect(409);
    await api().delete(`/api/v1/letters/${a.body.data.id}`).set(bearer(t.director.token)).expect(409);

    const link = await api().post(`/api/v1/letters/${a.body.data.id}/pdf-link`).set(bearer(t.director.token)).expect(200);
    const pdf = await pdfOf(link.body.data.url);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const signed = await api().get('/api/v1/letters?box=signed').set(bearer(t.director.token)).expect(200);
    expect(signed.body.items).toHaveLength(2);
  });

  it('gives unique numbers when several letters are signed at the same moment', async () => {
    const t = await team();
    await readySigner(t.director, 'X');
    const ids = await Promise.all(
      [1, 2, 3, 4].map(
        async (i) =>
          (
            await api()
              .post('/api/v1/letters')
              .set(bearer(t.director.token))
              .send({ ...letter, subject: `Letter ${i}` })
              .expect(201)
          ).body.data.id,
      ),
    );
    const token = await stepUp(t.director.token);
    const res = await Promise.all(ids.map((id) => api().post(`/api/v1/letters/${id}/sign`).set(bearer(t.director.token)).send({ stepUpToken: token })));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const seqs = res.map((r) => Number(r.body.data.memoNumber.split('/')[1])).sort();
    expect(seqs).toEqual([1, 2, 3, 4]);
  });

  it('shares by link, counts views, switches links off, and withdrawal shows on the check page', async () => {
    const t = await team();
    await readySigner(t.director);
    const a = await api().post('/api/v1/letters').set(bearer(t.director.token)).send(letter).expect(201);
    const id = a.body.data.id;
    await api().post(`/api/v1/letters/${id}/shares`).set(bearer(t.director.token)).send({ days: 7 }).expect(409); // not signed yet
    const signed = await api()
      .post(`/api/v1/letters/${id}/sign`)
      .set(bearer(t.director.token))
      .send({ stepUpToken: await stepUp(t.director.token) })
      .expect(200);

    const share = await api().post(`/api/v1/letters/${id}/shares`).set(bearer(t.director.token)).send({ days: 7 }).expect(201);
    const path = share.body.data.url.replace(/^https?:\/\/[^/]+/, '');
    expect(path).toMatch(/^\/l\/[A-Za-z0-9_-]{32}$/);
    const landing = await api().get(path).expect(200);
    expect(landing.text).toContain('Request for two new ATMs');
    expect(landing.text).toContain(signed.body.data.memoNumber);
    const file = await pdfOf(path + '/pdf?download=1');
    expect(file.headers['content-disposition']).toContain('attachment');
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const detail = await api().get(`/api/v1/letters/${id}`).set(bearer(t.director.token)).expect(200);
    expect(detail.body.data.shares[0].viewCount).toBe(1);

    const check = await api().get(`/v/${signed.body.data.verifyCode}`).expect(200);
    expect(check.text).toContain('Genuine letter');
    await api().get('/v/ZZZZ-ZZZZ').expect(404);

    await api().delete(`/api/v1/letters/${id}/shares/${share.body.data.id}`).set(bearer(t.director.token)).expect(204);
    await api().get(path).expect(404);

    const share2 = await api().post(`/api/v1/letters/${id}/shares`).set(bearer(t.director.token)).send({ days: 30 }).expect(201);
    await api().post(`/api/v1/letters/${id}/withdraw`).set(bearer(t.director.token)).send({ reason: 'Sent by mistake' }).expect(403); // needs PIN
    await api()
      .post(`/api/v1/letters/${id}/withdraw`)
      .set(bearer(t.director.token))
      .send({ reason: 'Sent by mistake', stepUpToken: await stepUp(t.director.token) })
      .expect(200);
    await api()
      .get(share2.body.data.url.replace(/^https?:\/\/[^/]+/, ''))
      .expect(404);
    const after = await api()
      .get(`/v/${signed.body.data.verifyCode.replace('-', '').toLowerCase()}`)
      .expect(200);
    expect(after.text).toContain('This letter was withdrawn');
  });
});

describe('assistant drafts, director signs', () => {
  it('runs draft -> submit -> changes asked -> resubmit -> sign with notifications', async () => {
    const t = await team();
    await readySigner(t.director);
    const signers = await api().get('/api/v1/letters/signers').set(bearer(t.assistant.token)).expect(200);
    expect(signers.body.items).toEqual([{ id: t.director.id, fullName: 'Abebe Director', self: false }]);

    const a = await api().post('/api/v1/letters').set(bearer(t.assistant.token)).send(letter).expect(201);
    const id = a.body.data.id;
    expect(a.body.data.signerId).toBe(t.director.id);

    // The draft PDF preview works for the writer, without signature
    const prev = await api().post(`/api/v1/letters/${id}/pdf-link`).set(bearer(t.assistant.token)).expect(200);
    expect(((await pdfOf(prev.body.data.url)).body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    await api().post(`/api/v1/letters/${id}/submit`).set(bearer(t.assistant.token)).send({ note: 'Ready for you' }).expect(200);
    const waiting = await api().get('/api/v1/letters?box=waiting').set(bearer(t.director.token)).expect(200);
    expect(waiting.body.items.map((x: any) => x.id)).toEqual([id]);
    const today = await api().get('/api/v1/today').set(bearer(t.director.token)).expect(200);
    expect(today.body.data.counters.lettersWaiting).toBe(1);
    const n1 = await api().get('/api/v1/notifications').set(bearer(t.director.token));
    expect(n1.body.items[0].title).toBe('Letter to sign: Request for two new ATMs');
    expect(n1.body.items[0].link).toBe(`/letters/${id}`);

    // While waiting, the assistant cannot change it; the assistant can never sign.
    await api().patch(`/api/v1/letters/${id}`).set(bearer(t.assistant.token)).send({ subject: 'Changed' }).expect(409);
    await api().post(`/api/v1/letters/${id}/sign`).set(bearer(t.assistant.token)).send({}).expect(403);

    await api().post(`/api/v1/letters/${id}/request-changes`).set(bearer(t.director.token)).send({ comment: 'Add the cost estimate' }).expect(200);
    const back = await api().get('/api/v1/letters?box=waiting').set(bearer(t.assistant.token)).expect(200);
    expect(back.body.items[0].status).toBe('changes_requested');

    await api()
      .patch(`/api/v1/letters/${id}`)
      .set(bearer(t.assistant.token))
      .send({ body: letter.body + '\n\nCost: 2.4 million birr.' })
      .expect(200);
    await api().post(`/api/v1/letters/${id}/submit`).set(bearer(t.assistant.token)).send({}).expect(200);
    // The director can add his own words before signing
    await api().patch(`/api/v1/letters/${id}`).set(bearer(t.director.token)).send({ subject: 'Request for two new ATMs in Hawassa' }).expect(200);
    await api()
      .post(`/api/v1/letters/${id}/sign`)
      .set(bearer(t.director.token))
      .send({ stepUpToken: await stepUp(t.director.token) })
      .expect(200);

    const d = await api().get(`/api/v1/letters/${id}`).set(bearer(t.assistant.token)).expect(200);
    expect(d.body.data.status).toBe('signed');
    expect(d.body.data.events.map((e: any) => e.kind)).toEqual(['submitted', 'changes_requested', 'submitted', 'edited', 'signed']);
    expect(d.body.data.can.share).toBe(true);
    const n2 = await api().get('/api/v1/notifications').set(bearer(t.assistant.token));
    expect(n2.body.items[0].title).toBe('Signed: Request for two new ATMs in Hawassa');
  });

  it('keeps letters between writer and signer, and inside the bank', async () => {
    const t = await team();
    const a = await api().post('/api/v1/letters').set(bearer(t.director.token)).send(letter).expect(201);
    await api().get(`/api/v1/letters/${a.body.data.id}`).set(bearer(t.bm.token)).expect(404);
    await api().get(`/api/v1/letters/${a.body.data.id}`).set(bearer(t.assistant.token)).expect(404); // not drafted by her
    // An assistant cannot write in the name of someone she does not assist
    const wrong = await api()
      .post('/api/v1/letters')
      .set(bearer(t.assistant.token))
      .send({ ...letter, signerId: t.bm.id });
    expect(wrong.status).toBe(422);

    const other = await team();
    await api().get(`/api/v1/letters/${a.body.data.id}`).set(bearer(other.director.token)).expect(404);
    const list = await api().get('/api/v1/letters?box=all').set(bearer(other.director.token)).expect(200);
    expect(list.body.items).toHaveLength(0);
  });

  it('returns MODULE_DISABLED when letters are switched off', async () => {
    const t = await team();
    await api()
      .put(`/api/v1/platform/banks/${t.bank.bankId}/modules`)
      .set(bearer(t.bank.superToken))
      .send({ modules: { letters: false } })
      .expect(200);
    const res = await api().get('/api/v1/letters').set(bearer(t.director.token));
    expect(res.body.error.code).toBe('MODULE_DISABLED');
  });
});
