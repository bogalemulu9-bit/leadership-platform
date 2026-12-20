// Model: data access for onboarding: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { BANK_ROLE_KEYS, normalizePhone, type RoleKey } from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { enabledModules, roleLabelMap } from '../../lib/bank';
import { ltreeLabel, sha256 } from '../../lib/crypto';
import { AppError, notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import type { AuthUser } from '../../middleware/auth';
import { publicUrl } from '../letters/letters.service';

export const MAX_LEVEL = 6;

// ---------------- Preview and import ----------------

export interface UnitRow {
  row: number;
  name: string;
  code: string;
  parentCode: string;
  status: 'new' | 'exists';
  error?: string;
}

export interface PersonRow {
  row: number;
  fullName: string;
  email: string;
  roleKey: string | null;
  roleText: string;
  unitCode: string;
  phone: string | null;
  status: 'new' | 'exists';
  error?: string;
}

// ---------------- Go-live checklist ----------------

export type Check = { key: string; level: 'required' | 'recommended' | 'optional'; ok: boolean; title: string; detail: string; screen?: string };

/** An onboarding import made by this admin. */
export const findImport = (ctx: Ctx, user: AuthUser, id: string) => withCtx(ctx, (trx) => trx('onboarding_imports').where({ id, created_by: user.id }).first());

/** Database work for POST /onboarding/:id/welcome-link. */
export const welcomeLink = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, (trx) => trx('onboarding_imports').where({ id, created_by: user.id }).first('welcome_file_id'));

/** Database work for GET /onboarding/imports. */
export const getImports = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) =>
    trx('onboarding_imports')
      .where('bank_id', user.bankId)
      .whereNot('status', 'discarded')
      .orderBy('created_at', 'desc')
      .limit(20)
      .select('id', 'file_name', 'status', 'result', 'welcome_file_id', 'created_at', 'imported_at'),
  );

/** Database work for GET /onboarding/checklist. */
export const getChecklist = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => {
    const modules = new Set(await enabledModules(trx, bankId));
    const n = async (q: any) => Number((await q.count('* as n').first())?.n ?? 0);
    const units = await n(trx('org_units').where({ bank_id: bankId, is_active: true }));
    const leaves = trx('org_units as o')
      .where({ 'o.bank_id': bankId, 'o.is_active': true })
      .whereNotExists((q) => q.select(trx.raw('1')).from('org_units as c').whereRaw('c.parent_id = o.id').where('c.is_active', true));
    const branches = await n(leaves.clone());
    const noCode = await n(leaves.clone().whereNull('o.code'));
    const noManager = await n(
      leaves
        .clone()
        .whereNotExists((q) =>
          q.select(trx.raw('1')).from('users as u').whereRaw('u.org_unit_id = o.id').where({ 'u.role_key': 'branch_manager', 'u.status': 'active' }),
        ),
    );
    const users = trx('users').where({ bank_id: bankId, status: 'active' }).whereNot('role_key', 'bank_admin');
    const total = await n(users.clone());
    const directors = await n(users.clone().where('role_key', 'regional_director'));
    const neverIn = await n(users.clone().whereNull('last_login_at'));
    const noPhone = await n(users.clone().whereNull('phone'));
    const leaders = users.clone().whereIn('role_key', ['regional_director', 'area_manager', 'branch_manager']);
    const leaderCount = await n(leaders.clone());
    const signers = await n(
      leaders
        .clone()
        .whereExists((q) => q.select(trx.raw('1')).from('signer_profiles as s').whereRaw('s.user_id = users.id').whereNotNull('s.signature_file_id')),
    );
    const noPin = await n(leaders.clone().whereNull('pin_hash'));
    const lastKpi = await trx('kpi_values').where('bank_id', bankId).max('period_date as d').first();
    const sms = await trx('integrations').where({ bank_id: bankId, kind: 'sms' }).first('provider');
    const tg = await trx('integrations').where({ bank_id: bankId, kind: 'telegram' }).first('id');
    const daysSince = lastKpi?.d ? Math.floor((Date.now() - new Date(lastKpi.d + 'T00:00:00Z').getTime()) / 86400000) : null;

    const items: Check[] = [
      {
        key: 'structure',
        level: 'required',
        ok: units > 0 && branches > 0,
        title: 'Structure is set up',
        detail: `${units} units, ${branches} branches`,
        screen: 'Structure',
      },
      {
        key: 'codes',
        level: 'required',
        ok: branches > 0 && noCode === 0,
        title: 'Every branch has a code',
        detail: noCode ? `${noCode} branches without a code (needed for the weekly file)` : 'All branches have codes',
        screen: 'Structure',
      },
      {
        key: 'director',
        level: 'required',
        ok: directors > 0,
        title: 'The director has an account',
        detail: directors ? `${directors} director account${directors === 1 ? '' : 's'}` : 'No regional director yet',
        screen: 'Users',
      },
      {
        key: 'managers',
        level: 'recommended',
        ok: branches > 0 && noManager === 0,
        title: 'Every branch has a branch manager',
        detail: noManager ? `${noManager} branches without a branch manager` : 'All branches covered',
        screen: 'Users',
      },
      {
        key: 'signed_in',
        level: 'recommended',
        ok: total > 0 && neverIn === 0,
        title: 'Everyone has signed in once',
        detail: neverIn ? `${neverIn} of ${total} people have never signed in` : `All ${total} people have signed in`,
        screen: 'PilotUsage',
      },
      {
        key: 'pins',
        level: 'recommended',
        ok: leaderCount > 0 && noPin === 0,
        title: 'Leaders have set a PIN',
        detail: noPin ? `${noPin} leaders without a PIN (needed to sign letters and send SMS)` : 'All leaders have a PIN',
      },
    ];
    if (modules.has('letters'))
      items.push({
        key: 'signatures',
        level: 'recommended',
        ok: leaderCount > 0 && signers === leaderCount,
        title: 'Leaders added signature and stamp',
        detail: `${signers} of ${leaderCount} leaders ready to sign letters`,
      });
    if (modules.has('dashboard'))
      items.push({
        key: 'kpi',
        level: 'recommended',
        ok: daysSince !== null && daysSince <= 8,
        title: 'Weekly branch file uploaded',
        detail: daysSince === null ? 'No KPI file uploaded yet' : `Last figures are ${daysSince} day${daysSince === 1 ? '' : 's'} old`,
        screen: 'BranchSettings',
      });
    if (modules.has('broadcasts')) {
      items.push({
        key: 'sms',
        level: 'optional',
        ok: !!sms && sms.provider !== 'test',
        title: 'SMS provider connected',
        detail: !sms ? 'Not connected: broadcasts go by app only' : sms.provider === 'test' ? 'Test mode: SMS are not really sent' : 'Connected',
        screen: 'Connections',
      });
      items.push({
        key: 'phones',
        level: 'optional',
        ok: total > 0 && noPhone === 0,
        title: 'Phone numbers for SMS',
        detail: noPhone ? `${noPhone} people without a phone number` : 'Everyone has a phone number',
        screen: 'Users',
      });
    }
    if (modules.has('hub'))
      items.push({
        key: 'telegram',
        level: 'optional',
        ok: !!tg,
        title: 'Telegram bot connected',
        detail: tg ? 'Connected' : 'Not connected (team groups still work)',
        screen: 'Connections',
      });
    items.push({
      key: 'email',
      level: 'optional',
      ok: modules.has('email'),
      title: 'Email approved by IT',
      detail: modules.has('email') ? 'Switched on' : 'Off until the bank IT approves IMAP/SMTP access (Super Admin switches it on)',
    });
    const required = items.filter((i) => i.level === 'required');
    return { ready: required.every((i) => i.ok), items };
  });

/** Database work for GET /onboarding/usage. */
export const getUsage = (ctx: Ctx, bankId: string, q: { days: number }) =>
  withCtx(ctx, async (trx) => {
    const labels = await roleLabelMap(trx, bankId);
    const since = trx.raw(`now() - (? || ' days')::interval`, [String(q.days)]);
    const activity = trx.raw(
      `(select a.user_id, a.created_at, a.entity from audit_log a where a.bank_id = ? and a.created_at > now() - (? || ' days')::interval and a.user_id is not null
        union all
        select r.user_id, r.created_at, null from refresh_tokens r join users u on u.id = r.user_id where u.bank_id = ? and r.created_at > now() - (? || ' days')::interval) as x`,
      [bankId, String(q.days), bankId, String(q.days)],
    );
    const daily = await trx
      .from(activity)
      .join('users as u', 'u.id', 'x.user_id')
      .whereNot('u.role_key', 'bank_admin')
      .select(trx.raw(`to_char(x.created_at at time zone 'Africa/Addis_Ababa', 'YYYY-MM-DD') as day`))
      .countDistinct('x.user_id as users')
      .groupBy('day')
      .orderBy('day');
    const people = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .where({ 'u.bank_id': bankId, 'u.status': 'active' })
      .whereNot('u.role_key', 'bank_admin')
      .select('u.id', 'u.full_name', 'u.role_key', 'o.name as unit_name', 'u.last_login_at')
      .select(
        trx.raw(
          `(select count(*) from audit_log a where a.user_id = u.id and a.created_at > now() - (? || ' days')::interval and a.action <> 'login') as actions`,
          [String(q.days)],
        ),
      )
      .select(
        trx.raw(
          `(select count(distinct date_trunc('day', y.t)) from (select created_at as t from audit_log a where a.user_id = u.id and a.created_at > now() - (? || ' days')::interval union all select created_at from refresh_tokens r where r.user_id = u.id and r.created_at > now() - (? || ' days')::interval) y) as active_days`,
          [String(q.days), String(q.days)],
        ),
      )
      .orderBy([{ column: 'active_days', order: 'desc' }, { column: 'u.full_name' }]);
    const modules = await trx('audit_log as a')
      .join('users as u', 'u.id', 'a.user_id')
      .where('a.bank_id', bankId)
      .where('a.created_at', '>', since)
      .whereNot('u.role_key', 'bank_admin')
      .whereNotIn('a.entity', ['user', 'org_unit'])
      .whereNot('a.action', 'login')
      .select('a.entity')
      .count('* as n')
      .groupBy('a.entity')
      .orderBy('n', 'desc')
      .limit(15);
    const total = people.length;
    const activePeople = people.filter((p: any) => Number(p.activeDays) > 0).length;
    return {
      days: q.days,
      total,
      active: activePeople,
      daily: daily.map((d: any) => ({ day: d.day, users: Number(d.users) })),
      modules: modules.map((m: any) => ({ entity: m.entity, n: Number(m.n) })),
      people: people.map((p: any) => ({
        id: p.id,
        fullName: p.fullName,
        role: labels[p.roleKey as RoleKey],
        unitName: p.unitName,
        lastLoginAt: p.lastLoginAt,
        actions: Number(p.actions),
        activeDays: Number(p.activeDays),
      })),
    };
  });

export const norm = (s: unknown) => String(s ?? '').trim();
export const key = (s: unknown) => norm(s).toUpperCase();

/** Database work for POST /onboarding/preview. */
export const preview = (ctx: Ctx, user: AuthUser, req: Request, sRows: string[][], pRows: string[][]) =>
  withCtx(ctx, async (trx) => {
    const bankId = user.bankId!;
    const labels = await roleLabelMap(trx, bankId);
    const existing = await trx('org_units').where('bank_id', bankId).select('id', 'code', 'level');
    const byCode = new Map(existing.filter((u: any) => u.code).map((u: any) => [key(u.code), u]));

    // Structure
    const units: UnitRow[] = [];
    const fileCodes = new Map<string, UnitRow>();
    sRows.forEach((r, i) => {
      const u: UnitRow = { row: i + 2, name: r[0], code: key(r[1]), parentCode: key(r[2]), status: 'new' };
      if (u.name.length < 2) u.error = 'Unit name is empty';
      else if (!u.code) u.error = 'Code is empty';
      else if (!/^[A-Z0-9][A-Z0-9_./-]{0,29}$/.test(u.code)) u.error = 'Code: letters, numbers, - . / _ only (up to 30)';
      else if (fileCodes.has(u.code)) u.error = `Code ${u.code} appears twice`;
      else if (u.parentCode === u.code) u.error = 'A unit cannot be its own parent';
      if (!u.error && byCode.has(u.code)) u.status = 'exists';
      if (u.code && !fileCodes.has(u.code)) fileCodes.set(u.code, u);
      units.push(u);
    });
    // Parents must exist (in the app or in the file) and levels must stay within the limit.
    const levelOf = (code: string, seen = new Set<string>()): number | null => {
      const ex: any = byCode.get(code);
      if (ex) return ex.level;
      const u = fileCodes.get(code);
      if (!u || u.error || seen.has(code)) return null;
      seen.add(code);
      if (!u.parentCode) return 1;
      const p = levelOf(u.parentCode, seen);
      return p === null ? null : p + 1;
    };
    for (const u of units) {
      if (u.error || u.status === 'exists') continue;
      if (u.parentCode && !byCode.has(u.parentCode) && !fileCodes.has(u.parentCode)) u.error = `Parent code ${u.parentCode} not found`;
      else {
        const lvl = levelOf(u.code);
        if (lvl === null) u.error = 'Parent chain is broken or loops';
        else if (lvl > MAX_LEVEL) u.error = `Too deep: at most ${MAX_LEVEL} levels`;
      }
    }

    // People
    const roleByText = new Map<string, string>();
    for (const r of BANK_ROLE_KEYS) {
      roleByText.set(r.toLowerCase(), r);
      roleByText.set(r.replace(/_/g, ' ').toLowerCase(), r);
      roleByText.set(String(labels[r]).toLowerCase(), r);
    }
    const emails = pRows.map((r) => r[1].toLowerCase()).filter(Boolean);
    const taken = new Set(
      emails.length ? (await trx('users').whereRaw('lower(email) = any(?)', [emails]).select('email')).map((u: any) => u.email.toLowerCase()) : [],
    );
    const seenEmail = new Set<string>();
    const people: PersonRow[] = pRows.map((r, i) => {
      const p: PersonRow = {
        row: i + 2,
        fullName: r[0],
        email: r[1].toLowerCase(),
        roleText: r[2],
        roleKey: roleByText.get(r[2].toLowerCase()) ?? null,
        unitCode: key(r[3]),
        phone: r[4] ? normalizePhone(r[4]) : null,
        status: 'new',
      };
      if (p.fullName.length < 2) p.error = 'Full name is empty';
      else if (!z.string().email().safeParse(p.email).success) p.error = 'Email is not valid';
      else if (seenEmail.has(p.email)) p.error = 'Email appears twice';
      else if (!p.roleKey) p.error = `Role "${p.roleText}" not known`;
      else if (r[4] && !p.phone) p.error = 'Phone is not valid';
      else if (!p.unitCode && !['bank_admin', 'assistant'].includes(p.roleKey)) p.error = 'Unit code is empty';
      else if (p.unitCode && !byCode.has(p.unitCode) && !(fileCodes.get(p.unitCode) && !fileCodes.get(p.unitCode)!.error))
        p.error = `Unit code ${p.unitCode} not found`;
      seenEmail.add(p.email);
      if (!p.error && taken.has(p.email)) p.status = 'exists';
      return p;
    });

    const plan = { units, people };
    const [row] = await trx('onboarding_imports')
      .insert({ bank_id: bankId, created_by: user.id, file_name: req.file!.originalname.slice(0, 200), plan: JSON.stringify(plan) })
      .returning(['id']);
    const count = (xs: { status: string; error?: string }[]) => ({
      new: xs.filter((x) => !x.error && x.status === 'new').length,
      exists: xs.filter((x) => !x.error && x.status === 'exists').length,
      errors: xs.filter((x) => x.error).length,
    });
    return {
      id: row.id,
      units: count(units),
      people: count(people),
      errors: [
        ...units.filter((u) => u.error).map((u) => ({ sheet: 'Structure', row: u.row, message: u.error })),
        ...people.filter((p) => p.error).map((p) => ({ sheet: 'People', row: p.row, message: p.error })),
      ].slice(0, 200),
      byRole: Object.entries(
        people
          .filter((p) => !p.error && p.status === 'new')
          .reduce((a: Record<string, number>, p) => ((a[labels[p.roleKey as RoleKey]] = (a[labels[p.roleKey as RoleKey]] ?? 0) + 1), a), {}),
      ).map(([role, n]) => ({ role, n })),
    };
  });

/** Creates the units and people of an import and keeps the welcome list. */
export const runImport = (ctx: Ctx, user: AuthUser, req: Request, id: string, newPeople: PersonRow[], creds: { email: string; pw: string; hash: string }[]) =>
  withCtx(ctx, async (trx) => {
    const imp = await trx('onboarding_imports').where({ id }).forUpdate().first();
    if (imp.status !== 'validated') throw new AppError('CONFLICT', 'This file was already imported');
    const bankId = user.bankId!;
    const labels = await roleLabelMap(trx, bankId);
    const units = (imp.plan.units as UnitRow[]).filter((u) => !u.error && u.status === 'new');
    const existing = await trx('org_units').where('bank_id', bankId).select('id', 'code', 'level', 'path', 'name');
    const byCode = new Map<string, any>(existing.filter((u: any) => u.code).map((u: any) => [key(u.code), u]));
    let created = 0;
    const pending = [...units];
    while (pending.length) {
      const i = pending.findIndex((u) => !u.parentCode || byCode.has(u.parentCode));
      if (i < 0) break; // remaining rows have no reachable parent (checked in preview)
      const u = pending.splice(i, 1)[0];
      if (byCode.has(u.code)) continue;
      const parent = u.parentCode ? byCode.get(u.parentCode) : null;
      const uid = crypto.randomUUID();
      const row = {
        id: uid,
        bank_id: bankId,
        parent_id: parent?.id ?? null,
        level: parent ? parent.level + 1 : 1,
        name: u.name,
        code: u.code,
        path: parent ? `${parent.path}.${ltreeLabel(uid)}` : ltreeLabel(uid),
      };
      await trx('org_units').insert(row);
      byCode.set(u.code, { ...row, path: row.path });
      created++;
    }
    const welcome: any[] = [];
    let added = 0;
    // Someone may have been added by hand since the preview: skip those emails.
    const taken = new Set(
      newPeople.length
        ? (
            await trx('users')
              .whereRaw('lower(email) = any(?)', [newPeople.map((p) => p.email)])
              .select('email')
          ).map((u: any) => u.email.toLowerCase())
        : [],
    );
    for (const p of newPeople) {
      if (taken.has(p.email)) continue;
      const c = creds.find((x) => x.email === p.email)!;
      const unit = p.unitCode ? byCode.get(p.unitCode) : null;
      await trx('users').insert({
        bank_id: bankId,
        org_unit_id: unit?.id ?? null,
        role_key: p.roleKey,
        full_name: p.fullName,
        email: p.email,
        phone: p.phone,
        password_hash: c.hash,
        must_change_password: true,
      });
      added++;
      welcome.push([p.fullName, p.email, labels[p.roleKey as RoleKey], unit?.name ?? '', c.pw]);
    }

    let welcomeFileId: string | null = null;
    if (welcome.length) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Welcome');
      ws.addRow(['Full name', 'Email', 'Role', 'Unit', 'Temporary password']);
      ws.getRow(1).font = { bold: true };
      welcome.forEach((w) => ws.addRow(w));
      ws.addRow([]);
      ws.addRow([
        `Open ${publicUrl('/')} on the phone, sign in with the email and this password, then choose a new password. Each temporary password works once.`,
      ]);
      ws.columns = [{ width: 26 }, { width: 32 }, { width: 22 }, { width: 26 }, { width: 20 }];
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      welcomeFileId = crypto.randomUUID();
      const k = `${bankId}/onboarding/${welcomeFileId}.xlsx`;
      await storage.put(k, buf);
      await trx('files').insert({
        id: welcomeFileId,
        bank_id: bankId,
        owner_id: user.id,
        is_private: true,
        storage_key: k,
        file_name: 'welcome-list.xlsx',
        mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size_bytes: buf.length,
        sha256: sha256(buf),
      });
    }
    const result = { unitsCreated: created, usersCreated: added };
    await trx('onboarding_imports')
      .where('id', id)
      .update({
        status: 'imported',
        imported_at: trx.fn.now(),
        result: JSON.stringify(result),
        welcome_file_id: welcomeFileId,
        plan: JSON.stringify({ units: [], people: [] }),
      });
    await audit(trx, ctx, 'import', 'onboarding', id, { after: result, req });
    return { ...result, hasWelcomeList: !!welcomeFileId };
  });

/** Database work for DELETE /onboarding/:id/welcome. */
export const removeWelcome = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const imp = await trx('onboarding_imports').where({ id, created_by: user.id }).first('welcome_file_id');
    if (!imp?.welcomeFileId) throw notFound('Welcome list');
    const f = await trx('files').where('id', imp.welcomeFileId).first('storage_key');
    await trx('onboarding_imports').where('id', id).update({ welcome_file_id: null });
    await trx('files').where('id', imp.welcomeFileId).del();
    if (f) await storage.remove(f.storageKey);
    await audit(trx, ctx, 'delete', 'welcome_list', id, { req });
  });
