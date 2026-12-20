import { beforeAll, describe, expect, it } from 'vitest';
import { systemCtx, withCtx } from '../src/db/knex';
import { cleanIdempotencyKeys } from '../src/middleware/idempotency';
import { api, bearer, newBank, newUnit, newUser, setup } from './helpers';

beforeAll(setup);

describe('changes sent again after being offline', () => {
  it('makes a change once, however often the phone sends it', async () => {
    const bank = await newBank();
    const region = await newUnit(bank.adminToken, 'Region');
    const director = await newUser(bank.adminToken, { roleKey: 'regional_director', orgUnitId: region.id });
    const other = await newUser(bank.adminToken, { roleKey: 'area_manager', orgUnitId: region.id });
    const key = 'offline-task-0001';
    const body = { title: 'Visit Yirgalem branch', dueDate: '2027-01-10' };
    const a = await api().post('/api/v1/tasks').set(bearer(director.token)).set('Idempotency-Key', key).send(body).expect(201);
    const b = await api().post('/api/v1/tasks').set(bearer(director.token)).set('Idempotency-Key', key).send(body).expect(201);
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(b.body.data.id).toBe(a.body.data.id);
    const mine = await api().get('/api/v1/tasks?view=mine').set(bearer(director.token)).expect(200);
    expect(mine.body.items.filter((t: any) => t.title === 'Visit Yirgalem branch')).toHaveLength(1);

    // The same key from another person is their own change.
    await api().post('/api/v1/tasks').set(bearer(other.token)).set('Idempotency-Key', key).send(body).expect(201);
    // Reusing a key for a different change is refused.
    await api().post('/api/v1/notes').set(bearer(director.token)).set('Idempotency-Key', key).send({ body: 'x' }).expect(422);
    // A refused change is refused again the same way.
    const bad1 = await api().post('/api/v1/tasks').set(bearer(director.token)).set('Idempotency-Key', 'offline-bad-01').send({ title: '' }).expect(422);
    const bad2 = await api().post('/api/v1/tasks').set(bearer(director.token)).set('Idempotency-Key', 'offline-bad-01').send({ title: '' }).expect(422);
    expect(bad2.body).toEqual(bad1.body);
    // Not signed in: nothing is kept.
    await api().post('/api/v1/tasks').set('Idempotency-Key', 'offline-anon-01').send(body).expect(401);
    await api().post('/api/v1/tasks').set(bearer(director.token)).set('Idempotency-Key', 'no').send(body).expect(422);
    // Without a key, nothing changes.
    await api().post('/api/v1/tasks').set(bearer(director.token)).send(body).expect(201);

    // Old keys are forgotten.
    await withCtx(systemCtx, (trx) =>
      trx('idempotency_keys')
        .where('key', key)
        .update({ created_at: trx.raw(`now() - interval '3 days'`) }),
    );
    await cleanIdempotencyKeys();
    expect(await withCtx(systemCtx, (trx) => trx('idempotency_keys').where('key', key))).toHaveLength(0);
  });
});
