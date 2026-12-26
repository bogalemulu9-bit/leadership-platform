// Controller: handles each ai request, using the model and the view.
import * as model from './ai.model';
import { hasPermission } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AppError, forbidden } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';
import type { Trx } from '../../db/knex';
import { dashboardData } from '../dashboard/dashboard.model';
import { mailAccess } from '../mail/mail-auth.service';
import { fetchMessage, withImap } from '../mail/mail-client.service';
import { run } from './ai.model';
import { AI_DATA_AREAS, TRANSLATE_LANGUAGES } from '@blp/shared';
import { complete } from '../../integrations/ai';
import { buildMasker } from './mask.service';
import { gather, levels, parsePlan, PLANNER_PROMPT, routeQuestion } from './ask.service';

/** Take the first JSON object in a model's answer (models sometimes wrap it in ```json fences). */
export function firstJson(text: string): any {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

/** How the organisation is described to the AI: "a regional office of an Ethiopian bank", "an Ethiopian government office". */
async function orgPhrase(trx: Trx, bankId: string) {
  const b = await trx('banks').where('id', bankId).first('name', 'org_type');
  const kind =
    b?.orgType === 'government' ? 'government office' : b?.orgType === 'company' ? 'company' : b?.orgType === 'bank' || !b?.orgType ? 'bank' : 'organisation';
  return `an office of ${b?.name ?? 'an Ethiopian ' + kind} (an Ethiopian ${kind})`;
}

/** Two recent signed letters of this organisation in the same language, so drafts follow its own wording and format. */
async function styleExamples(trx: Trx, u: { id: string; bankId: string | null }, language: string) {
  const rows = await trx('letters')
    .where({ status: 'signed', language })
    .whereNull('deleted_at')
    .orderByRaw('(signer_id = ? OR drafter_id = ?) DESC, updated_at DESC', [u.id, u.id])
    .limit(2)
    .select('subject', 'body');
  if (!rows.length) return '';
  const ex = rows.map((l: any, i: number) => `Example ${i + 1}. Subject: ${l.subject}\n${String(l.body ?? '').slice(0, 1200)}`).join('\n\n');
  return `Follow the wording, tone and structure of these letters from the same office (do not copy their facts):\n${ex}\n\n`;
}

/** GET /ai/status */
export const getStatus = async (req: Request, res: Response) => {
  const data = await model.getStatus(req.ctx!, req.user!);
  res.json({ data });
};

/** POST /ai/letter */
export const letter = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      instruction: z.string().trim().min(5, 'Say in a few words what the letter is about').max(3000),
      language: z.enum(['en', 'am']).default('en'),
      recipient: z.string().trim().max(200).optional(),
      current: z.string().max(20000).optional(),
    }),
    req.body,
  );
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'letters', async (trx) => ({
    system:
      `You draft formal letters for ${await orgPhrase(trx, req.user!.bankId!)}. Write in ${body.language === 'am' ? 'Amharic (formal Ethiopian business Amharic)' : 'clear, formal English'}. ` +
      (await styleExamples(trx, req.user!, body.language)) +
      'Write only the subject and the body paragraphs: no letterhead, date, reference number, greeting line, closing or signature (the app adds those). ' +
      'Keep it short: 2 to 4 paragraphs. Keep every placeholder such as [PERSON 1] exactly as written. Never invent figures, names or dates. ' +
      'Answer with JSON only: {"subject": "...", "body": "..."} with paragraphs separated by a blank line.',
    user: `${body.recipient ? `Recipient: ${body.recipient}\n` : ''}What the letter should say: ${body.instruction}${body.current ? `\n\nImprove this existing draft instead of starting again:\n${body.current}` : ''}`,
    maxTokens: 1200,
  }));
  const j = firstJson(r.text);
  res.json({ data: { subject: j?.subject ?? '', body: j?.body ?? r.text, masked: r.masked } });
};

/** POST /ai/email */
export const email = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      instruction: z.string().trim().min(3, 'Say in a few words what to write').max(3000),
      replyTo: z.string().max(20000).optional(),
      tone: z.enum(['formal', 'friendly', 'short']).default('formal'),
    }),
    req.body,
  );
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'email', async () => ({
    system:
      `You write work emails for a leader at an Ethiopian bank. Tone: ${body.tone}. Write only the email body (greeting, text, closing line), no subject and no signature block. ` +
      'Reply in the language of the instruction. Keep every placeholder such as [PERSON 1] exactly as written. Never invent figures, names or dates.',
    user: `${body.replyTo ? `The email I am replying to:\n${body.replyTo.slice(0, 6000)}\n\n` : ''}What my email should say: ${body.instruction}`,
  }));
  res.json({ data: { body: r.text, masked: r.masked } });
};

/** POST /ai/summarize-email */
export const summarizeEmail = async (req: Request, res: Response) => {
  const body = parse(z.object({ messageId: uuid }), req.body);
  if (req.user!.role === 'assistant') throw forbidden();
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'email', async (trx) => {
    const m = await trx('mail_messages as m')
      .join('mail_accounts as a', 'a.id', 'm.account_id')
      .where({ 'm.id': body.messageId, 'a.user_id': req.user!.id })
      .first('m.*');
    if (!m) throw new AppError('NOT_FOUND', 'Message not found');
    const a = await trx('mail_accounts').where('id', m.accountId).first();
    const { settings: st, password } = await mailAccess(a);
    const parsed = await withImap(st, password, (c) => fetchMessage(c, m.folder, Number(m.uid), false));
    return {
      system:
        'Summarise a work email for a busy bank leader. Answer in the email\'s language. Give: one line on what it is about, up to 3 bullets of key facts, and a line starting "To do:" with what the reader must do and by when (or "To do: nothing"). Keep placeholders such as [PERSON 1] as written.',
      user: `From: ${m.fromName ?? m.fromAddr}\nSubject: ${parsed?.subject ?? m.subject}\n\n${(parsed?.text ?? '').slice(0, 8000)}`,
      maxTokens: 500,
    };
  });
  res.json({ data: { summary: r.text } });
};

/** POST /ai/briefing: A short spoken-style briefing built only from facts the app already shows on Today. */
export const briefing = async (req: Request, res: Response) => {
  const u = req.user!;
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'briefing', async (trx) => {
    const today = new Date().toISOString().slice(0, 10);
    const tasks = await trx('tasks')
      .where('assignee_id', u.id)
      .whereNull('deleted_at')
      .whereNot('status', 'done')
      .where('due_date', '<=', today)
      .orderBy('due_date')
      .limit(10)
      .select('title', 'due_date');
    const given = await trx('tasks as t')
      .join('users as a', 'a.id', 't.assignee_id')
      .where('t.created_by', u.id)
      .whereNot('t.assignee_id', u.id)
      .whereNull('t.deleted_at')
      .whereNot('t.status', 'done')
      .where('t.due_date', '<', today)
      .limit(10)
      .select('t.title', 'a.full_name as who', 't.status');
    const directives = await trx('directives')
      .where('created_by', u.id)
      .whereNull('deleted_at')
      .whereNotIn('status', ['done', 'reported'])
      .orderBy('due_date')
      .limit(5)
      .select('title', 'due_date');
    const letters = await trx('letters').where({ signer_id: u.id, status: 'submitted' }).whereNull('deleted_at').count('* as n').first();
    let branches = '';
    if (hasPermission(u.role, 'dashboard.view') && u.unitId) {
      const d = await dashboardData(trx, { id: u.id, bankId: u.bankId, role: u.role, unitId: u.unitId }, {});
      branches = d.branches
        .filter((b) => b.flagged)
        .slice(0, 8)
        .map((b) => `${b.name}: ${b.flags.map((f) => `${d.kpis.find((k) => k.key === f)?.label} ${b.values[f].pct}% of plan`).join(', ')}`)
        .join('\n');
    }
    return {
      system:
        'You brief a regional bank leader at the start of the day. From the facts given, write at most 6 short bullets, most urgent first, then one line "Focus today:" with the single most important thing. Use only the facts given; do not invent anything. Keep placeholders such as [PERSON 1] as written. English.',
      user: [
        `Today: ${today}`,
        `My tasks due or overdue: ${tasks.map((t: any) => `${t.title} (due ${t.dueDate})`).join('; ') || 'none'}`,
        `Tasks I gave that are late: ${given.map((t: any) => `${t.title} (${t.who}, ${t.status})`).join('; ') || 'none'}`,
        `Head Office directives open: ${directives.map((d: any) => `${d.title} (due ${d.dueDate})`).join('; ') || 'none'}`,
        `Letters waiting for my signature: ${letters?.n ?? 0}`,
        `Branches below plan:\n${branches || 'none'}`,
      ].join('\n'),
      maxTokens: 500,
    };
  });
  res.json({ data: { briefing: r.text } });
};

// ---------------------------------------------------------------- ask about my work

/** POST /ai/ask: answer a question from the app's data, through fixed read-only questions run with the person's own access. */
export const ask = async (req: Request, res: Response) => {
  const body = parse(z.object({ question: z.string().trim().min(3, 'Ask a question').max(1000), language: z.enum(['en', 'am']).optional() }), req.body);
  const u = req.user!;
  const amharic = /[\u1200-\u137F]/.test(body.question) || body.language === 'am';
  let looked: { label: string; count: number; local: boolean }[] = [];
  let skipped: string[] = [];
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'ask', async (trx, s) => {
    const me = await trx('users').where('id', u.id).first('ai_data_off');
    const lv = levels(s.data, me?.aiDataOff ?? []);
    let calls = routeQuestion(body.question);
    // The words did not say it: let the AI choose from the list of questions (it can only name them).
    if (!calls.length) {
      const first = s.connections[0]!;
      try {
        const q = first.isLocal ? body.question : (await buildMasker(trx, u.bankId!)).mask(body.question);
        const plan = await complete(first.cfg, PLANNER_PROMPT, q, 150);
        calls = parsePlan(plan.text);
      } catch {
        calls = [];
      }
    }
    const g = await gather(trx, u, calls, lv);
    skipped = g.skipped;
    const anyLocalOnly = g.facts.some((f) => f.cloudLines.length < f.lines.length);
    const hasLocal = s.connections.some((c) => c.isLocal);
    looked = g.facts.map((f) => ({ label: f.label, count: f.count, local: lv[f.area] === 'local' }));
    const factsText = (pick: 'lines' | 'cloudLines') =>
      g.facts.length
        ? g.facts.map((f) => (f[pick].length ? f[pick].join('\n') : `${f.label}: kept on the organisation's own server`)).join('\n\n')
        : 'No data was needed or allowed.';
    const system =
      `You are the work assistant of a leader in an Ethiopian organisation. Answer the question using ONLY the facts given. ` +
      `If the facts do not contain the answer, say so in one sentence and suggest where in the app to look. Never invent numbers, names or dates. ` +
      `Keep placeholders such as [PERSON 1] exactly as written. Be brief: a short sentence or a few bullets. ` +
      `Answer in ${amharic ? 'Amharic' : 'English'}.` +
      (g.skipped.length ? ` These data areas are switched off for the AI: ${g.skipped.join(', ')}; say so if the question needs them.` : '');
    return {
      system,
      user: `Question: ${body.question}\n\nFacts:\n${factsText('lines')}`,
      userForCloud: `Question: ${body.question}\n\nFacts:\n${factsText('cloudLines')}`,
      // Only local-only data, and an AI on the own server is connected: send it there only.
      localOnly: anyLocalOnly && hasLocal && g.facts.every((f) => !f.cloudLines.length),
      maxTokens: 600,
    };
  });
  res.json({ data: { answer: r.text, used: looked, skipped, service: r.service, local: r.local, masked: r.masked } });
};

/** POST /ai/translate: translate text into another language with the organisation's AI service. */
export const translate = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      text: z.string().trim().min(1, 'Write or paste the text').max(8000),
      to: z.string().refine((c) => TRANSLATE_LANGUAGES.some((l) => l.code === c), 'Choose a language'),
      from: z.string().optional(),
    }),
    req.body,
  );
  const to = TRANSLATE_LANGUAGES.find((l) => l.code === body.to)!;
  const from = TRANSLATE_LANGUAGES.find((l) => l.code === body.from);
  const r = await run({ user: req.user!, ctx: req.ctx! }, 'translate', async () => ({
    system:
      `You are a professional translator for an Ethiopian organisation. Translate the user's text ${from ? `from ${from.label} ` : ''}into ${to.label}. ` +
      'Keep the meaning, tone and formatting (paragraphs, lists). Keep placeholders such as [PERSON 1], numbers, dates and names exactly as written. ' +
      'Answer with the translation only, nothing else.',
    user: body.text,
    maxTokens: Math.min(4000, Math.ceil(body.text.length * 1.5) + 200),
  }));
  res.json({ data: { text: r.text, to: to.code, service: r.service, local: r.local } });
};

/** PUT /ai/my-data: switch data areas off (or on again) for the AI, for myself only. */
export const myData = async (req: Request, res: Response) => {
  const body = parse(z.object({ off: z.array(z.enum(AI_DATA_AREAS)).max(20) }), req.body);
  res.json({ data: await model.setMyDataOff(req.ctx!, req.user!, [...new Set(body.off)]) });
};
