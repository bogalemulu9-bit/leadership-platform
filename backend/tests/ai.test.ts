import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { http } from '../src/integrations/http';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);
const realFetch = http.fetch;
afterAll(() => {
  http.fetch = realFetch;
});

/** Fake AI providers: records what was sent and answers like each real API. */
function fakeAi(answer: (sentText: string) => string) {
  const calls: { url: string; headers: any; body: string }[] = [];
  http.fetch = async (url: string, init?: RequestInit) => {
    const body = String(init?.body ?? '');
    calls.push({ url, headers: init?.headers, body });
    const j = JSON.parse(body);
    const sent = JSON.stringify(j);
    const text = answer(sent);
    if (url.includes('openai.com')) return Response.json({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 120, completion_tokens: 80 } });
    if (url.includes('googleapis.com'))
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 60 } });
    if (url.includes('anthropic.com')) return Response.json({ content: [{ type: 'text', text }], usage: { input_tokens: 90, output_tokens: 70 } });
    return new Response('nope', { status: 404 });
  };
  return calls;
}

async function world() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const branch = await newUnit(region.id ? bank.adminToken : bank.adminToken, 'Hawassa Branch', region.id);
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Tesfaye Alemu Bekele' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id, fullName: 'Meseret Hailu' });
  await api().post('/api/v1/customers').set(bearer(director.token)).send({ orgUnitId: branch.id, name: 'Sidama Coffee Union' }).expect(201);
  return { bank, region, branch, director, am };
}

describe('AI assistant', () => {
  it('is off until the Bank Admin connects a provider; the key is never returned', async () => {
    const t = await world();
    expect((await api().get('/api/v1/ai/status').set(bearer(t.director.token))).body.data.enabled).toBe(false);
    await api().post('/api/v1/ai/letter').set(bearer(t.director.token)).send({ instruction: 'Thank the branch for the deposit result' }).expect(403);
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.director.token))
      .send({ provider: 'test', features: { letters: true, email: true, briefing: true } })
      .expect(403);
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'openai', features: { letters: true, email: true, briefing: true } })
      .expect(422);
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'openai', apiKey: 'sk-test-abcdef123456', features: { letters: true, email: false, briefing: true } })
      .expect(200);
    const got = await api().get('/api/v1/connections/ai').set(bearer(t.bank.adminToken)).expect(200);
    expect(got.body.data).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini', apiKey: '••••3456' });
    expect(JSON.stringify(got.body)).not.toContain('sk-test');
    const st = await api().get('/api/v1/ai/status').set(bearer(t.director.token)).expect(200);
    expect(st.body.data).toMatchObject({
      enabled: true,
      provider: 'ChatGPT (OpenAI)',
      features: { letters: true, email: false, briefing: true },
      remainingToday: 30,
    });
    await api().post('/api/v1/ai/email').set(bearer(t.director.token)).send({ instruction: 'Ask for the report' }).expect(403);
  });

  it('masks people, customers, emails and long numbers, and puts the names back', async () => {
    const t = await world();
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'anthropic', apiKey: 'sk-ant-xyz9876', features: { letters: true, email: true, briefing: true } })
      .expect(200);
    const calls = fakeAi((sent) => {
      const person = sent.match(/\[PERSON \d+\]/)?.[0] ?? '?';
      const cust = sent.match(/\[CUSTOMER \d+\]/)?.[0] ?? '?';
      return '```json\n' + JSON.stringify({ subject: `Recognition of ${cust}`, body: `Dear ${person},\n\nWe thank ${cust} for its deposits.` }) + '\n```';
    });
    const r = await api()
      .post('/api/v1/ai/letter')
      .set(bearer(t.director.token))
      .send({ instruction: 'Write to meseret hailu to thank Sidama Coffee Union. Copy tesfaye.alemu@awashbank.com, phone +251 91 123 4567.', language: 'en' })
      .expect(200);
    const sent = calls[0].body;
    for (const real of ['Meseret', 'Hailu', 'Sidama', 'Coffee Union', 'awashbank', '123 4567']) expect(sent).not.toContain(real);
    expect(sent).toContain('[PERSON 1]');
    expect(calls[0].headers['x-api-key']).toBe('sk-ant-xyz9876');
    expect(r.body.data).toEqual({
      subject: 'Recognition of Sidama Coffee Union',
      body: 'Dear meseret hailu,\n\nWe thank Sidama Coffee Union for its deposits.',
      masked: 4,
    });
  });

  it('works with Gemini and ChatGPT, logs counts only, and stops at the daily limit', async () => {
    const t = await world();
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'gemini', apiKey: 'AIza-key-0001', features: { letters: true, email: true, briefing: true }, dailyLimit: 2 })
      .expect(200);
    const calls = fakeAi(() => 'Dear team, please send the report by Friday.');
    const e = await api()
      .post('/api/v1/ai/email')
      .set(bearer(t.am.token))
      .send({ instruction: 'Ask branches for the weekly report', tone: 'short' })
      .expect(200);
    expect(e.body.data.body).toContain('Friday');
    expect(calls[0].url).toContain('gemini-2.5-flash:generateContent');
    expect(calls[0].headers['x-goog-api-key']).toBe('AIza-key-0001');
    const b = await api().post('/api/v1/ai/briefing').set(bearer(t.am.token)).send({}).expect(200);
    expect(b.body.data.briefing).toContain('Friday');
    await api().post('/api/v1/ai/email').set(bearer(t.am.token)).send({ instruction: 'One more' }).expect(429);
    const usage = await api().get('/api/v1/connections/ai/usage').set(bearer(t.bank.adminToken)).expect(200);
    expect(usage.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ fullName: 'Meseret Hailu', feature: 'email', requests: 1, inputTokens: 100 })]),
    );
    expect(JSON.stringify(usage.body)).not.toContain('weekly report');

    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'openai', apiKey: 'sk-1', features: { letters: true, email: true, briefing: true } })
      .expect(200);
    const tst = await api().post('/api/v1/connections/ai/test').set(bearer(t.bank.adminToken)).expect(200);
    expect(tst.body.data.ok).toBe(true);
    expect(calls.at(-1)!.url).toContain('api.openai.com');
    // A rejected key is reported plainly.
    http.fetch = async () => Response.json({ error: { message: 'Incorrect API key provided' } }, { status: 401 });
    const bad = await api().post('/api/v1/connections/ai/test').set(bearer(t.bank.adminToken)).expect(422);
    expect(bad.body.error.message).toContain('Incorrect API key');
  });
});

describe('a saved key that can no longer be read', () => {
  it('shows the AI assistant as off instead of failing', async () => {
    const t = await world();
    await api()
      .put('/api/v1/connections/ai')
      .set(bearer(t.bank.adminToken))
      .send({ provider: 'test', features: { letters: true, email: true, briefing: true } })
      .expect(200);
    // As if it had been saved with another SECRETS_KEY.
    const { systemCtx, withCtx } = await import('../src/db/knex');
    await withCtx(systemCtx, (trx) =>
      trx('ai_connections')
        .where({ bank_id: t.bank.bankId })
        .update({ config_enc: Buffer.alloc(64, 7) }),
    );
    const st = await api().get('/api/v1/ai/status').set(bearer(t.director.token)).expect(200);
    expect(st.body.data.enabled).toBe(false);
    // The settings still open, and say the key must be pasted again.
    const conn = await api().get('/api/v1/connections/ai').set(bearer(t.bank.adminToken)).expect(200);
    expect(conn.body.data.connections[0]).toMatchObject({ unreadable: true, apiKey: null });
  });
});
