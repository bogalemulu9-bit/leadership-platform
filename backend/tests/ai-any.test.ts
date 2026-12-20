import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { http } from '../src/integrations/http';
import { api, bearer, login, newBank, newUnit, newUser, setup, SUPER } from './helpers';

beforeAll(setup);
const realFetch = http.fetch;
afterAll(() => {
  http.fetch = realFetch;
});

/**
 * Fake OpenAI-compatible services (DeepSeek in the cloud, Ollama on the own server).
 * Records what each one received. A service in `down` answers with an error.
 */
function fakeServices(answer: (url: string, body: any) => string, down: string[] = []) {
  const calls: { url: string; auth: string | undefined; body: any }[] = [];
  http.fetch = async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, auth: (init?.headers as any)?.Authorization, body });
    if (down.some((d) => url.includes(d))) return Response.json({ error: { message: 'Server busy' } }, { status: 503 });
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] });
    return Response.json({ model: body.model, choices: [{ message: { content: answer(url, body) } }], usage: { prompt_tokens: 50, completion_tokens: 20 } });
  };
  return calls;
}
const sent = (c: { body: any }) => c.body.messages.map((m: any) => m.content).join('\n');

async function world() {
  const bank = await newBank();
  const region = await newUnit(bank.adminToken, 'South Region');
  const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id, fullName: 'Tesfaye Alemu Bekele' });
  const am = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id, fullName: 'Meseret Hailu' });
  return { bank, region, director, am };
}

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

describe('any AI service', () => {
  it('lets the Super Admin paste a key for an organisation (DeepSeek), load its models and test it; the key never comes back', async () => {
    const t = await world();
    const sa = (await login(SUPER.email, SUPER.password)).accessToken;
    const base = `/api/v1/platform/banks/${t.bank.bankId}/ai`;
    const calls = fakeServices(() => 'The connection works.');
    const setup = (await api().get(base).set(bearer(sa)).expect(200)).body.data;
    expect(setup.presets.map((p: any) => p.key)).toEqual(expect.arrayContaining(['deepseek', 'openrouter', 'gemini', 'ollama', 'custom']));
    expect(setup.connections).toEqual([]);
    // The models list, before saving.
    const models = (
      await api()
        .post(`${base}/models`)
        .set(bearer(sa))
        .send({ provider: 'compatible', baseUrl: 'https://api.deepseek.com', apiKey: 'sk-deepseek-123456' })
        .expect(200)
    ).body.items;
    expect(models).toContain('deepseek-flash');
    // http:// on the internet is refused (the key would travel unencrypted); a model is needed.
    await api()
      .post(`${base}/services`)
      .set(bearer(sa))
      .send({ name: 'DeepSeek', provider: 'compatible', baseUrl: 'http://api.deepseek.com', apiKey: 'k', model: 'deepseek-flash' })
      .expect(422);
    await api()
      .post(`${base}/services`)
      .set(bearer(sa))
      .send({ name: 'DeepSeek', provider: 'compatible', baseUrl: 'https://api.deepseek.com', apiKey: 'k' })
      .expect(422);
    const svc = (
      await api()
        .post(`${base}/services`)
        .set(bearer(sa))
        .send({ name: 'DeepSeek', provider: 'compatible', baseUrl: 'https://api.deepseek.com/', apiKey: 'sk-deepseek-123456', model: 'deepseek-flash' })
        .expect(201)
    ).body.data;
    expect(svc).toMatchObject({ name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', apiKey: '••••3456', isLocal: false, priority: 1 });
    const test = (await api().post(`${base}/services/${svc.id}/test`).set(bearer(sa)).expect(200)).body.data;
    expect(test).toMatchObject({ ok: true, model: 'deepseek-flash' });
    expect(calls.at(-1)).toMatchObject({ url: 'https://api.deepseek.com/chat/completions', auth: 'Bearer sk-deepseek-123456' });
    // The organisation admin sees it too, without the key.
    const mine = (await api().get('/api/v1/connections/ai/setup').set(bearer(t.bank.adminToken)).expect(200)).body.data;
    expect(JSON.stringify(mine)).not.toContain('sk-deepseek-123456');
    // Other organisations' admins cannot touch it.
    const other = await newBank();
    await api().patch(`/api/v1/connections/ai/services/${svc.id}`).set(bearer(other.adminToken)).send({ name: 'x y' }).expect(404);
    // The director can now draft with it.
    const st = (await api().get('/api/v1/ai/status').set(bearer(t.director.token)).expect(200)).body.data;
    expect(st).toMatchObject({ enabled: true, provider: 'DeepSeek', features: { ask: true, translate: true, letters: true } });
  });

  it('tries the next service when one is down, and keeps names away from the cloud but not from the own server', async () => {
    const t = await world();
    const adm = bearer(t.bank.adminToken);
    const local = (
      await api()
        .post('/api/v1/connections/ai/services')
        .set(adm)
        .send({ name: 'Our server (Ollama)', provider: 'compatible', baseUrl: 'http://localhost:11434/v1', model: 'qwen3:8b' })
        .expect(201)
    ).body.data;
    expect(local.isLocal).toBe(true);
    await api()
      .post('/api/v1/connections/ai/services')
      .set(adm)
      .send({ name: 'OpenRouter free', provider: 'compatible', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-1', model: 'openrouter/free' })
      .expect(201);
    // Own server first: it receives the real name.
    let calls = fakeServices(() => 'Translated: Ato Tesfaye Alemu Bekele will visit.');
    const r1 = (
      await api().post('/api/v1/ai/translate').set(bearer(t.director.token)).send({ text: 'Tesfaye Alemu Bekele will visit the branch.', to: 'am' }).expect(200)
    ).body.data;
    expect(r1).toMatchObject({ local: true, service: 'Our server (Ollama)' });
    expect(calls).toHaveLength(1);
    expect(sent(calls[0]!)).toContain('Tesfaye Alemu Bekele');
    // Own server down: OpenRouter answers, and gets [PERSON 1] instead of the name; the answer has the name back.
    calls = fakeServices((_u, b) => `Answer about ${b.messages[1].content.match(/\[PERSON \d\]/)?.[0]}`, ['localhost:11434']);
    const r2 = (
      await api().post('/api/v1/ai/translate').set(bearer(t.director.token)).send({ text: 'Tesfaye Alemu Bekele will visit the branch.', to: 'om' }).expect(200)
    ).body.data;
    expect(r2).toMatchObject({ local: false, service: 'OpenRouter free', text: 'Answer about Tesfaye Alemu Bekele' });
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['localhost:11434', 'openrouter.ai']);
    expect(sent(calls[1]!)).not.toContain('Tesfaye');
    expect(sent(calls[1]!)).toContain('Afaan Oromoo');
    // A failed try does not use up the daily limit; usage records the service and counts only.
    const usage = (await api().get('/api/v1/connections/ai/usage').set(adm).expect(200)).body.items;
    expect(JSON.stringify(usage)).not.toContain('will visit');
  });

  it('answers questions from the data, with the person’s own access, and only for the data allowed', async () => {
    const t = await world();
    const adm = bearer(t.bank.adminToken);
    await api()
      .post('/api/v1/connections/ai/services')
      .set(adm)
      .send({ name: 'DeepSeek', provider: 'compatible', baseUrl: 'https://api.deepseek.com', apiKey: 'sk-1', model: 'deepseek-flash' })
      .expect(201);
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'Budget meeting with the CEO', type: 'work', startsAt: inMinutes(60) })
      .expect(201);
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.director.token))
      .send({ title: 'Doctor visit', type: 'personal', startsAt: inMinutes(90) })
      .expect(201);
    // The area manager's appointment must never reach the director's answer.
    await api()
      .post('/api/v1/appointments')
      .set(bearer(t.am.token))
      .send({ title: 'Secret area review', type: 'work', startsAt: inMinutes(60) })
      .expect(201);

    let calls = fakeServices(() => 'You have 2 appointments today.');
    const a = (await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'What are my appointments today?' }).expect(200)).body.data;
    expect(a.answer).toBe('You have 2 appointments today.');
    expect(a.used).toEqual([{ label: 'Your appointments today', count: 2, local: false }]);
    // One call only (the words chose the question); the cloud got the work meeting but not the personal one, nor the colleague's.
    expect(calls).toHaveLength(1);
    const s = sent(calls[0]!);
    expect(s).toContain('Budget meeting with the CEO');
    expect(s).not.toContain('Doctor visit');
    expect(s).toContain('1 personal appointment');
    expect(s).not.toContain('Secret area review');

    // Amharic question: Amharic answer requested.
    calls = fakeServices(() => 'ዛሬ 2 ቀጠሮዎች አሉዎት።');
    await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'ዛሬ ምን ቀጠሮ አለኝ?' }).expect(200);
    expect(calls[0]!.body.messages[0].content).toContain('Answer in Amharic');

    // The person switches appointments off for the AI: nothing is read, and the AI is told it is off.
    await api()
      .put('/api/v1/ai/my-data')
      .set(bearer(t.director.token))
      .send({ off: ['appointments'] })
      .expect(200);
    calls = fakeServices(() => 'Appointments are switched off for the AI.');
    const b = (await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'What are my appointments today?' }).expect(200)).body.data;
    expect(b).toMatchObject({ used: [], skipped: ['appointments'] });
    expect(sent(calls[0]!)).not.toContain('Budget meeting');
    await api().put('/api/v1/ai/my-data').set(bearer(t.director.token)).send({ off: [] }).expect(200);

    // The organisation keeps tasks on its own server only: with only a cloud service, the task facts are not sent.
    await api()
      .put('/api/v1/connections/ai/policy')
      .set(adm)
      .send({ data: { tasks: 'local' } })
      .expect(200);
    await api()
      .post('/api/v1/tasks')
      .set(bearer(t.director.token))
      .send({ title: 'Prepare the recovery plan', dueDate: '2030-01-10', assigneeId: t.am.id })
      .expect(201);
    calls = fakeServices(() => 'Your tasks are kept on your own server.');
    const c = (await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'Which tasks are open?' }).expect(200)).body.data;
    expect(c.used[0]).toMatchObject({ local: true });
    expect(sent(calls[0]!)).not.toContain('recovery plan');

    // A question without clear words: the AI picks from the list of questions (it can only name them).
    calls = fakeServices((_u, body) =>
      body.messages[0].content.includes('read-only questions')
        ? '{"calls":[{"tool":"appointments","range":"tomorrow"},{"tool":"drop_table"}]}'
        : 'Nothing tomorrow.',
    );
    const d = (await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'Am I busy then, the day after today?' }).expect(200)).body
      .data;
    expect(calls).toHaveLength(2);
    expect(d.used).toEqual([{ label: 'Your appointments tomorrow', count: 0, local: false }]);

    // The organisation switches "ask" off.
    await api()
      .put('/api/v1/connections/ai/policy')
      .set(adm)
      .send({ features: { ask: false } })
      .expect(200);
    await api().post('/api/v1/ai/ask').set(bearer(t.director.token)).send({ question: 'What are my appointments today?' }).expect(403);
  });
});
