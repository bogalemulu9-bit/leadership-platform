import pino from 'pino';
import { config } from '../../config';
import { systemCtx, withCtx, type Trx } from '../../db/knex';
import { http } from '../../integrations/http';
import { addDays, todayIn } from '../../lib/dates';
import { enqueue, PermanentError, registerJob, registerSchedule } from '../../lib/jobs';

const log = pino({ name: 'push' });

// Phone push through Expo's push service (it hands Android messages to Firebase and iOS ones to Apple).
// Every in-app notification is also pushed, unless the person switched push off or it is quiet hours.

export interface PushMessage {
  title: string;
  body?: string | null;
  link?: string | null;
}

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export async function queuePush(trx: Trx, bankId: string | null, userId: string, m: PushMessage) {
  const has = await trx.raw('select 1 from device_tokens where user_id = ? limit 1', [userId]);
  if (!has.rows.length) return;
  await enqueue(trx, 'push.send', { userId, ...m }, { bankId, maxAttempts: 4 });
}

/** Local hour in the bank's time zone (0–23). */
const hourIn = (timeZone: string, d = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(d));

registerJob(
  'push.send',
  async ({ userId, title, body, link }) => {
  const { tokens, prefs, tz } = await withCtx(systemCtx, async (trx) => {
    const tokens = (await trx('device_tokens').where('user_id', userId).select('push_token')).map((t: any) => t.pushToken);
    const s = await trx('user_settings').where('user_id', userId).first('notification_prefs');
    const b = await trx('users as u').leftJoin('banks as b', 'b.id', 'u.bank_id').where('u.id', userId).first('b.timezone');
    return { tokens, prefs: (s?.notificationPrefs ?? {}) as Record<string, boolean>, tz: b?.timezone ?? 'Africa/Addis_Ababa' };
  });
  if (!tokens.length || prefs.push === false) return;
  const h = hourIn(tz);
  if (prefs.quietHours && (h >= 22 || h < 6)) return; // still in the app's notification list

  const res = await http.fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(config.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${config.EXPO_ACCESS_TOKEN}` } : {}),
    },
    body: JSON.stringify(
      tokens.map((to: string) => ({
        to,
        title: String(title).slice(0, 120),
        body: body ? String(body).slice(0, 240) : undefined,
        data: { link: link ?? null },
        sound: 'default',
        priority: 'high',
        channelId: 'default',
      })),
    ),
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`Expo push answered ${res.status}`);
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new PermanentError(`Expo push refused: ${JSON.stringify(j).slice(0, 200)}`);
  // Phones that uninstalled the app or turned notifications off: forget their tokens.
  const dead = (j.data ?? [])
    .map((t: any, i: number) => (t?.status === 'error' && t?.details?.error === 'DeviceNotRegistered' ? tokens.at(i) : null))
    .filter(Boolean);
  if (dead.length) await withCtx(systemCtx, (trx) => trx('device_tokens').whereIn('push_token', dead).del());
  },
  async ({ userId }, error) => {
    log.error({ event: 'push_send_failed', userId, error }, 'Push notification permanently failed');
  },
);

const timeText = (d: Date, timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

/** Appointment reminders: "In 30 min: Meeting with Area 1 managers, 10:30, Hawassa office". */
export async function sendDueReminders() {
  await withCtx(systemCtx, async (trx) => {
    const due = await trx('appointments as a')
      .join('banks as b', 'b.id', 'a.bank_id')
      .leftJoin('user_settings as s', 's.user_id', 'a.owner_id')
      .whereNull('a.deleted_at')
      .whereNull('a.reminded_at')
      .where('a.reminder_minutes', '>', 0)
      .where('a.starts_at', '>', trx.fn.now())
      .whereRaw(`a.starts_at - make_interval(mins => a.reminder_minutes) <= now()`)
      .whereRaw(`coalesce((s.notification_prefs->>'reminders')::boolean, true)`)
      .limit(500)
      .select('a.id', 'a.bank_id', 'a.owner_id', 'a.title', 'a.starts_at', 'a.place', 'a.reminder_minutes', 'b.timezone', 's.language');
    for (const a of due) {
      const mins = Math.max(1, Math.round((new Date(a.startsAt).getTime() - Date.now()) / 60000));
      const title = a.language === 'am' ? `በ${mins} ደቂቃ፡ ${a.title}` : `In ${mins} min: ${a.title}`;
      const body = [timeText(new Date(a.startsAt), a.timezone), a.place].filter(Boolean).join(', ');
      await trx('notifications').insert({ bank_id: a.bankId, user_id: a.ownerId, event: 'appointment.reminder', title, body, link: `/appointments/${a.id}` });
      await queuePush(trx, a.bankId, a.ownerId, { title, body, link: `/appointments/${a.id}` });
    }
    if (due.length) {
      await trx('appointments').whereIn('id', due.map((a) => a.id)).update({ reminded_at: trx.fn.now() });
    }
  });
}

/** Morning summary, once a day after 7:30 local time, to people with the app on a phone. Push only. */
export async function sendMorningSummaries(now = new Date()) {
  await withCtx(systemCtx, async (trx) => {
    const banks = await trx('banks').where('status', 'active').select('id', 'timezone');
    for (const b of banks) {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: b.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(now)
        .split(':')
        .map(Number);
      const minutes = parts[0] * 60 + parts[1];
      if (minutes < 7 * 60 + 30 || minutes >= 10 * 60) continue;
      const today = todayIn(b.timezone, now);
      const people = await trx('users as u')
        .leftJoin('user_settings as s', 's.user_id', 'u.id')
        .where({ 'u.bank_id': b.id, 'u.status': 'active' })
        .whereNotIn('u.role_key', ['bank_admin'])
        .whereExists((q) => q.select(trx.raw('1')).from('device_tokens as d').whereRaw('d.user_id = u.id'))
        .where((w) => w.whereNull('s.last_summary_on').orWhere('s.last_summary_on', '<', today))
        .whereRaw(`coalesce((s.notification_prefs->>'morningSummary')::boolean, true)`)
        .select('u.id', 's.language');
      if (!people.length) continue;
      const userIds = people.map((p: any) => p.id);

      // Batch all 4 metric queries across all users at once — O(4) queries instead of O(4n).
      const [apptRows, taskRows, letterRows, findingRows] = await Promise.all([
        trx('appointments')
          .whereIn('owner_id', userIds)
          .whereNull('deleted_at')
          .whereRaw(`(starts_at at time zone ?)::date = ?`, [b.timezone, today])
          .groupBy('owner_id')
          .select('owner_id', trx.raw('count(*) as n')),
        trx('tasks')
          .whereIn('assignee_id', userIds)
          .whereNull('deleted_at')
          .whereNot('status', 'done')
          .where('due_date', '<=', today)
          .groupBy('assignee_id')
          .select('assignee_id', trx.raw('count(*) as n')),
        trx('letters')
          .whereIn('signer_id', userIds)
          .where('status', 'submitted')
          .whereNull('deleted_at')
          .groupBy('signer_id')
          .select('signer_id', trx.raw('count(*) as n')),
        trx('audit_findings')
          .whereIn('responsible_id', userIds)
          .whereNull('deleted_at')
          .whereNot('status', 'closed')
          .where('due_date', '<=', addDays(today, 3))
          .groupBy('responsible_id')
          .select('responsible_id', trx.raw('count(*) as n')),
      ]);

      const apptMap = new Map(apptRows.map((r: any) => [r.ownerId, Number(r.n)]));
      const taskMap = new Map(taskRows.map((r: any) => [r.assigneeId, Number(r.n)]));
      const letterMap = new Map(letterRows.map((r: any) => [r.signerId, Number(r.n)]));
      const findingMap = new Map(findingRows.map((r: any) => [r.responsibleId, Number(r.n)]));

      for (const p of people) {
        const appts = apptMap.get(p.id) ?? 0;
        const tasks = taskMap.get(p.id) ?? 0;
        const letters = letterMap.get(p.id) ?? 0;
        const findings = findingMap.get(p.id) ?? 0;
        const am = p.language === 'am';
        const bits = (
          am
            ? [appts && `${appts} ቀጠሮ`, tasks && `${tasks} የደረሰ ተግባር`, letters && `${letters} የሚፈረም ደብዳቤ`, findings && `${findings} የደረሰ የኦዲት ግኝት`]
            : [
                appts && `${appts} appointment${appts === 1 ? '' : 's'}`,
                tasks && `${tasks} task${tasks === 1 ? '' : 's'} due`,
                letters && `${letters} letter${letters === 1 ? '' : 's'} to sign`,
                findings && `${findings} finding${findings === 1 ? '' : 's'} due`,
              ]
        ).filter(Boolean);
        await trx('user_settings').insert({ user_id: p.id, last_summary_on: today }).onConflict('user_id').merge({ last_summary_on: today });
        if (bits.length) await queuePush(trx, b.id, p.id, { title: am ? 'እንደምን አደሩ። ዛሬ፡' : 'Good morning. Today:', body: bits.join(' · '), link: '/today' });
      }
    }
  });
}

registerSchedule('appointment-reminders', 60_000, sendDueReminders);
registerSchedule('morning-summary', 5 * 60_000, () => sendMorningSummaries());
