import { BANK_ROLE_KEYS, DEFAULT_LEVEL_LABELS, DEFAULT_ROLE_LABELS, MODULE_KEYS, MODULES_OFF_BY_DEFAULT } from '@blp/shared';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { config } from '../config';
import { insertBankDefaults } from '../lib/bankDefaults';
import { hashSecret, ltreeLabel, sha256 } from '../lib/crypto';
import { encryptJson } from '../lib/secrets';
import { storage } from '../lib/storage';
import { ensureTeamChannels } from '../modules/hub/hub.model';
import { caseTypesOf } from '../modules/visitors/visitors.model';
import { leaveTypesOf } from '../modules/people/people.model';
import { kpisOf, periodOf, settingsOf as pmsSettingsOf } from '../modules/performance/performance.model';
import { addDays, todayIn } from '../lib/dates';
import { db, systemCtx, withCtx, type Trx } from './knex';
import { typesOf } from '../modules/approvals/approvals.model';
import { categoriesOf, fiscalYearOf, settingsOf as budgetSettings } from '../modules/budget/budget.model';
import { categoriesOf as assetCategories } from '../modules/assets/assets.model';
import { createHash, randomUUID } from 'node:crypto';
import { typesOf as documentTypes } from '../modules/documents/documents.model';
import { categoriesOf as caseCategories } from '../modules/complaints/complaints.model';
import { topicsOf as kbTopics } from '../modules/knowledge/knowledge.model';
import { migrateLatest } from './migrate';

/**
 * npm run seed            -> creates the Super Admin from SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD (once)
 * npm run seed -- --reset-super-admin -> sets the Super Admin password again from SUPER_ADMIN_PASSWORD
 * npm run seed -- --demo  -> also creates "Demo Bank" with a region, 3 areas, 9 branches and one user per role
 */
export async function seedSuperAdmin(trx: Trx, email: string, password: string, reset = false) {
  const exists = await trx('users').whereRaw('lower(email) = lower(?)', [email]).first('id', 'role_key');
  if (exists) {
    if (reset && exists.roleKey === 'super_admin') {
      await trx('users')
        .where('id', exists.id)
        .update({ password_hash: await hashSecret(password), failed_logins: 0, locked_until: null, status: 'active' });
      await trx('refresh_tokens').where('user_id', exists.id).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    }
    return exists.id as string;
  }
  const [u] = await trx('users')
    .insert({
      role_key: 'super_admin',
      full_name: 'Super Admin',
      email: email.toLowerCase(),
      password_hash: await hashSecret(password),
      must_change_password: false,
    })
    .returning('id');
  return u.id as string;
}

async function unit(trx: Trx, bankId: string, name: string, parent: { id: string; path: string; level: number } | null, code?: string) {
  const id = crypto.randomUUID();
  const path = parent ? `${parent.path}.${ltreeLabel(id)}` : ltreeLabel(id);
  const level = parent ? parent.level + 1 : 1;
  await trx('org_units').insert({ id, bank_id: bankId, parent_id: parent?.id ?? null, level, name, code: code ?? null, path });
  return { id, path, level };
}

export async function seedDemoBank(trx: Trx, password = 'Welcome2026') {
  const existing = await trx('banks').where('short_name', 'DEMO').first('id');
  if (existing) {
    // Bank already exists — add any users introduced after the first seed run.
    const bankId = existing.id as string;
    const hash = await hashSecret(password);
    const uploaderEmail = 'data.uploader@demo.bank';
    const hasUploader = await trx('users').where('bank_id', bankId).whereRaw('lower(email) = ?', [uploaderEmail]).first('id');
    if (!hasUploader) {
      await trx('users').insert({
        bank_id: bankId,
        org_unit_id: null,
        role_key: 'data_uploader',
        full_name: 'Demo Data Uploader',
        email: uploaderEmail,
        password_hash: hash,
        must_change_password: false,
      });
      console.log('Added data_uploader demo user to existing Demo Bank');
    }
    return bankId;
  }
  const [bank] = await trx('banks').insert({ name: 'Demo Bank', short_name: 'DEMO' }).returning('id');
  const bankId = bank.id as string;
  await trx('role_labels').insert(BANK_ROLE_KEYS.map((k) => ({ bank_id: bankId, role_key: k, label: DEFAULT_ROLE_LABELS[k] })));
  await trx('org_level_labels').insert(DEFAULT_LEVEL_LABELS.map((l) => ({ bank_id: bankId, ...l })));
  await trx('bank_modules').insert(MODULE_KEYS.map((k) => ({ bank_id: bankId, module_key: k, enabled: !MODULES_OFF_BY_DEFAULT.includes(k) })));
  await insertBankDefaults(trx, bankId);

  const region = await unit(trx, bankId, 'South Region', null, 'SR');
  const areas = [];
  for (let a = 1; a <= 3; a++) {
    const area = await unit(trx, bankId, `Area ${a}`, region, `SR-A${a}`);
    areas.push(area);
    for (let b = 1; b <= 3; b++) await unit(trx, bankId, `Branch ${a}${b}`, area, `SR-A${a}-B${b}`);
  }
  const firstBranch = await trx('org_units').where({ bank_id: bankId, level: 3 }).orderBy('name').first('id');
  const hash = await hashSecret(password);
  const people: [string, string, string | null][] = [
    ['bank_admin', 'Demo Admin', null],
    ['regional_director', 'Demo Director', region.id],
    ['area_manager', 'Demo Area Manager', areas[0].id],
    ['area_officer', 'Demo Area Officer', areas[0].id],
    ['branch_manager', 'Demo Branch Manager', firstBranch.id],
    ['branch_supervisor', 'Demo Supervisor', firstBranch.id],
    ['branch_officer', 'Demo Officer', firstBranch.id],
    ['assistant', 'Demo Assistant', region.id],
    ['reception', 'Demo Reception', region.id],
    ['data_uploader', 'Demo Data Uploader', null],
  ];
  const ids: Record<string, string> = {};
  for (const [role, name, unitId] of people) {
    const [u] = await trx('users')
      .insert({
        bank_id: bankId,
        org_unit_id: unitId,
        role_key: role,
        full_name: name,
        email: `${role.replace(/_/g, '.')}@demo.bank`,
        password_hash: hash,
        must_change_password: false,
      })
      .returning('id');
    ids[role] = u.id;
  }
  await trx('assistant_links').insert({ bank_id: bankId, assistant_id: ids.assistant, principal_id: ids.regional_director });
  await trx('notifications').insert({
    bank_id: bankId,
    user_id: ids.regional_director,
    event: 'welcome',
    title: 'Welcome to the Bank Leadership Platform',
    body: 'Tasks, appointments and notes arrive in the next update.',
  });
  return bankId;
}

/** Sample tasks, appointments, notes, a directive, a report and contacts for the Demo Bank (added once). */
export async function seedDemoContent(trx: Trx, bankId: string) {
  const has = await trx('tasks').where('bank_id', bankId).first('id');
  if (has) return;
  const u = async (email: string) => (await trx('users').where('email', email).first('id', 'org_unit_id'))!;
  const dir = await u('regional.director@demo.bank');
  const am = await u('area.manager@demo.bank');
  const bm = await u('branch.manager@demo.bank');
  const day = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const at = (n: number, h: number, m = 0) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    d.setUTCHours(h - 3, m, 0, 0); // Addis Ababa is UTC+3
    return d;
  };
  const [directive] = await trx('directives')
    .insert({
      bank_id: bankId,
      org_unit_id: dir.orgUnitId,
      created_by: dir.id,
      title: 'Submit Q1 deposit mobilization plan',
      from_name: 'VP Retail Banking',
      due_date: day(5),
      memo_number: 'HQ/RB/0451',
      status: 'in_progress',
    })
    .returning('id');
  await trx('tasks').insert([
    {
      bank_id: bankId,
      org_unit_id: am.orgUnitId,
      created_by: dir.id,
      assignee_id: am.id,
      title: 'Send Area 1 deposit plan',
      due_date: day(2),
      priority: 'high',
      source_type: 'directive',
      source_id: directive.id,
    },
    {
      bank_id: bankId,
      org_unit_id: bm.orgUnitId,
      created_by: dir.id,
      assignee_id: bm.id,
      title: 'Close the cash-count audit finding',
      due_date: day(-1),
      status: 'in_progress',
    },
    {
      bank_id: bankId,
      org_unit_id: dir.orgUnitId,
      created_by: dir.id,
      assignee_id: dir.id,
      is_private: true,
      title: 'Call the CEO office about the branch opening',
      due_date: day(0),
    },
    {
      bank_id: bankId,
      org_unit_id: dir.orgUnitId,
      created_by: dir.id,
      assignee_id: dir.id,
      is_private: true,
      title: 'Prepare talking points for the area meeting',
      due_date: day(1),
    },
  ]);
  await trx('appointments').insert([
    {
      bank_id: bankId,
      owner_id: dir.id,
      title: 'Area 1 managers meeting',
      type: 'work',
      starts_at: at(0, 9),
      ends_at: at(0, 10, 30),
      place: 'Regional office',
      agenda: JSON.stringify(['Deposit plan', 'NPL follow-up', 'Staffing']),
    },
    { bank_id: bankId, owner_id: dir.id, title: 'Branch visit: Branch 11', type: 'work', starts_at: at(0, 11, 30), place: 'Branch 11' },
    { bank_id: bankId, owner_id: dir.id, title: 'Call with Head Office', type: 'work', starts_at: at(0, 15) },
    { bank_id: bankId, owner_id: dir.id, title: 'Family dinner', type: 'personal', starts_at: at(0, 19) },
    { bank_id: bankId, owner_id: dir.id, title: 'Key customer meeting', type: 'work', starts_at: at(1, 10), place: 'Customer office' },
  ]);
  await trx('notes').insert([
    {
      bank_id: bankId,
      owner_id: dir.id,
      type: 'idea',
      title: 'Weekend banking',
      body: 'Try Saturday opening in two busy branches for one month and compare deposits.',
      tags: ['deposits'],
      pinned: true,
    },
    { bank_id: bankId, owner_id: dir.id, type: 'quick', body: 'Ask HR about the teller vacancy in Branch 12.', tags: ['staff', 'branch12'] },
  ]);
  await trx('report_schedules').insert([
    { bank_id: bankId, owner_id: dir.id, name: 'Weekly deposit report', repeat: 'weekly', day: 5, start_date: day(-1), recipient: 'Retail Banking' },
    { bank_id: bankId, owner_id: dir.id, name: 'Monthly NPL report', repeat: 'monthly', day: 5, start_date: day(0), recipient: 'Credit Department' },
  ]);
  await trx('contacts').insert([
    { bank_id: bankId, kind: 'hq', name: 'VP Retail Banking office', phone: '+251 11 000 0001', department: 'Retail Banking', created_by: dir.id },
    { bank_id: bankId, kind: 'hq', name: 'Credit Department', phone: '+251 11 000 0002', department: 'Credit', email: 'credit@demo.bank', created_by: dir.id },
  ]);
}

export async function runSeed(argv: string[]) {
  await migrateLatest();
  await withCtx(systemCtx, async (trx) => {
    if (config.SUPER_ADMIN_EMAIL && config.SUPER_ADMIN_PASSWORD) {
      const reset = argv.includes('--reset-super-admin');
      await seedSuperAdmin(trx, config.SUPER_ADMIN_EMAIL, config.SUPER_ADMIN_PASSWORD, reset);
      console.log(`Super Admin ready: ${config.SUPER_ADMIN_EMAIL}${reset ? ' (password reset)' : ''}`);
    } else {
      console.log('SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD not set: Super Admin not created');
    }
    if (argv.includes('--demo')) {
      const bankId = await seedDemoBank(trx);
      await seedDemoContent(trx, bankId);
      await seedDemoLetters(trx, bankId);
      await seedDemoBranches(trx, bankId);
      await seedDemoCommunication(trx, bankId);
      await seedDemoVisitors(trx, bankId);
      await seedDemoSharing(trx, bankId);
      await seedDemoPeople(trx, bankId);
      await seedDemoPerformance(trx, bankId);
      await seedDemoProjects(trx, bankId);
      await seedDemoApprovals(trx, bankId);
      await seedDemoBudget(trx, bankId);
      await seedDemoAssets(trx, bankId);
      await seedDemoDocuments(trx, bankId);
      await seedDemoCases(trx, bankId);
      await seedDemoKnowledge(trx, bankId);
      console.log('Demo Bank ready. Users: <role>@demo.bank (e.g. regional.director@demo.bank, data.uploader@demo.bank), password Welcome2026');
    }
  });
  await db.destroy();
}

/** Drawn demo pictures (clearly fake) so the letter flow can be tried without photographing a real signature. */
function demoPng(kind: 'signature' | 'stamp') {
  const w = kind === 'stamp' ? 320 : 520;
  const h = kind === 'stamp' ? 320 : 180;
  const p = new PNG({ width: w, height: h });
  const ink = kind === 'stamp' ? [52, 64, 170] : [20, 32, 96];
  const dot = (cx: number, cy: number, r: number) => {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const px = Math.round(cx + x),
          py = Math.round(cy + y);
        if (px < 0 || py < 0 || px >= w || py >= h || x * x + y * y > r * r) continue;
        const i = (py * w + px) * 4;
        p.data[i] = ink[0];
        p.data[i + 1] = ink[1];
        p.data[i + 2] = ink[2];
        p.data[i + 3] = 235;
      }
  };
  if (kind === 'signature') {
    for (let t = 0; t <= 1; t += 0.0008) dot(30 + t * 440, 95 + Math.sin(t * 15) * 55 * (1 - t * 0.6) + Math.sin(t * 47) * 8, 3);
    for (let t = 0; t <= 1; t += 0.002) dot(120 + t * 360, 150 - t * 12, 2);
  } else {
    for (let a = 0; a < Math.PI * 2; a += 0.002) {
      dot(160 + Math.cos(a) * 148, 160 + Math.sin(a) * 148, 4);
      dot(160 + Math.cos(a) * 100, 160 + Math.sin(a) * 100, 3);
    }
    for (let x = 75; x <= 245; x += 1) dot(x, 160, 3);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      dot(160 + Math.cos(a) * 124, 160 + Math.sin(a) * 124, 7);
    }
  }
  return PNG.sync.write(p);
}

/** Demo letters: the director's signer profile with drawn signature and stamp, one letter from the assistant waiting for signature, one draft. */
export async function seedDemoLetters(trx: Trx, bankId: string) {
  if (await trx('letters').where('bank_id', bankId).first('id')) return;
  const dir = await trx('users').where('email', 'regional.director@demo.bank').first('id', 'org_unit_id');
  const asst = await trx('users').where('email', 'assistant@demo.bank').first('id');
  if (!dir) return;
  const profile: Record<string, unknown> = {
    user_id: dir.id,
    bank_id: bankId,
    memo_prefix: 'DB/SR',
    title_on_letter: 'Regional Director, South Region',
    title_on_letter_am: 'የደቡብ ሪጅን ዳይሬክተር',
  };
  for (const kind of ['signature', 'stamp'] as const) {
    const id = crypto.randomUUID();
    const png = demoPng(kind);
    const key = `${bankId}/signers/${dir.id}/${kind}-${id}.png`;
    await storage.put(key, png);
    await trx('files').insert({
      id,
      bank_id: bankId,
      owner_id: dir.id,
      is_private: true,
      storage_key: key,
      file_name: `${kind}.png`,
      mime_type: 'image/png',
      size_bytes: png.length,
      sha256: sha256(png),
    });
    profile[`${kind}_file_id`] = id;
  }
  await trx('signer_profiles').insert(profile).onConflict('user_id').ignore();
  if (asst) {
    await trx('assistant_links').insert({ bank_id: bankId, assistant_id: asst.id, principal_id: dir.id }).onConflict(['assistant_id', 'principal_id']).ignore();
    const [l] = await trx('letters')
      .insert({
        bank_id: bankId,
        org_unit_id: dir.orgUnitId,
        signer_id: dir.id,
        drafter_id: asst.id,
        language: 'en',
        status: 'submitted',
        submitted_at: trx.fn.now(),
        recipient_name: 'Ato Dawit Bekele',
        recipient_title: 'Director, Retail Banking',
        recipient_org: 'Head Office',
        recipient_address: 'Addis Ababa',
        subject: 'Request for two additional ATMs in Hawassa',
        body: 'With reference to the above subject, South Region respectfully requests two additional ATMs for the Hawassa Piassa and Tabor branches.\n\nIn the last quarter, card transactions at these branches grew by 22% and customers queue for more than 30 minutes at peak hours.\n\nWe kindly request your approval at your earliest convenience.',
        cc: 'Area Manager, Area 1',
        their_ref: null,
      })
      .returning('id');
    await trx('letter_events').insert({ bank_id: bankId, letter_id: l.id, author_id: asst.id, kind: 'submitted', body: 'Ready for your signature' });
    await trx('notifications').insert({
      bank_id: bankId,
      user_id: dir.id,
      event: 'letter.submitted',
      title: 'Letter to sign: Request for two additional ATMs in Hawassa',
      body: 'From Demo Assistant',
      link: `/letters/${l.id}`,
    });
  }
  await trx('letters').insert({
    bank_id: bankId,
    org_unit_id: dir.orgUnitId,
    signer_id: dir.id,
    drafter_id: dir.id,
    language: 'am',
    recipient_name: 'ለሁሉም የደቡብ ሪጅን ቅርንጫፎች',
    subject: 'የሩብ ዓመት የተቀማጭ ገንዘብ ዕቅድ',
    body: 'ሁሉም ቅርንጫፎች የሩብ ዓመቱን የተቀማጭ ገንዘብ ዕቅዳቸውን እስከ ሳምንቱ መጨረሻ ድረስ ለዲስትሪክት ጽሕፈት ቤት እንዲያቀርቡ እናሳስባለን።',
  });
}

/** Demo branch data: 8 weeks of KPIs for every branch, overdue loans, visits, findings, key customers, staff notes. */
export async function seedDemoBranches(trx: Trx, bankId: string) {
  if (await trx('kpi_values').where('bank_id', bankId).first('kpi_id')) return;
  const kpis = await trx('kpi_definitions').where('bank_id', bankId);
  const k = (key: string) => kpis.find((x: any) => x.key === key)!.id;
  const branches = await trx('org_units').where({ bank_id: bankId, level: 3 }).orderBy('name').select('id', 'name');
  const user = async (email: string) => (await trx('users').where('email', email).first('id', 'org_unit_id', 'full_name'))!;
  const dir = await user('regional.director@demo.bank');
  const am = await user('area.manager@demo.bank');
  const bm = await user('branch.manager@demo.bank');
  const sup = await user('branch.supervisor@demo.bank');
  const day = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Weekly snapshots. Branch 12 is behind on deposits; Branch 23 has a rising NPL ratio.
  for (let w = 7; w >= 0; w--) {
    const period = day(-7 * w);
    const growth = 1 + (7 - w) * 0.012;
    for (const [i, b] of branches.entries()) {
      const size = 60 + i * 9;
      const depPlan = Math.round(size * 1_000_000 * growth);
      const depFactor = b.name === 'Branch 12' ? 0.8 + (7 - w) * 0.004 : 0.93 + rnd() * 0.12;
      const nplActual = b.name === 'Branch 23' ? 5.2 + (7 - w) * 0.35 : 3.2 + rnd() * 2;
      const rows = [
        { kpi: 'deposits', plan: depPlan, actual: Math.round(depPlan * depFactor) },
        { kpi: 'loans', plan: Math.round(depPlan * 0.55), actual: Math.round(depPlan * 0.55 * (0.92 + rnd() * 0.12)) },
        { kpi: 'npl_ratio', plan: 5, actual: Math.round(nplActual * 100) / 100 },
        { kpi: 'new_accounts', plan: 120 + i * 10, actual: Math.round((120 + i * 10) * (0.88 + rnd() * 0.25)) },
        { kpi: 'digital_users', plan: 300 + i * 25, actual: Math.round((300 + i * 25) * (0.9 + rnd() * 0.2)) },
      ];
      await trx('kpi_values').insert(
        rows.map((r) => ({ bank_id: bankId, org_unit_id: b.id, kpi_id: k(r.kpi), period_date: period, plan: r.plan, actual: r.actual })),
      );
    }
  }

  const by = (n: string) => branches.find((b: any) => b.name === n)!.id;
  await trx('watchlist_loans').insert(
    [
      ['Branch 11', 'Abebe Trading PLC', 4_800_000, 128, 'Visit the business with the area manager', day(2)],
      ['Branch 11', 'Hawassa Flour Mill', 2_150_000, 64, 'Restructuring request under review', day(-1)],
      ['Branch 12', 'Lake Side Hotel', 9_400_000, 185, 'Legal notice sent; follow up with Legal', day(5)],
      ['Branch 13', 'Mulu Construction', 1_200_000, 35, 'Phone call to the owner', day(0)],
      ['Branch 21', 'Sidama Coffee Exporters', 6_700_000, 97, 'Waiting for export proceeds', day(10)],
      ['Branch 23', 'Dilla Transport', 3_300_000, 142, 'Collateral valuation', day(-3)],
      ['Branch 23', 'Yirgalem Farm Supply', 850_000, 48, null, null],
    ].map(([unit, name, amount, days, action, date]) => ({
      bank_id: bankId,
      org_unit_id: by(unit as string),
      borrower_name: name,
      amount,
      days_overdue: days,
      next_action: action,
      next_action_date: date,
      created_by: dir.id,
    })),
  );

  const tpl = await trx('checklist_templates').where({ bank_id: bankId, is_default: true }).first();
  const items: any[] = tpl.items;
  const [done] = await trx('visits')
    .insert({
      bank_id: bankId,
      org_unit_id: by('Branch 11'),
      visitor_id: am.id,
      template_id: tpl.id,
      items: JSON.stringify(items),
      planned_date: day(-6),
      status: 'completed',
      score: 85.7,
      completed_at: new Date(Date.now() - 6 * 86400000),
    })
    .returning('id');
  await trx('visit_answers').insert(
    items.map((it, i) => ({
      visit_id: done.id,
      bank_id: bankId,
      item_key: it.key,
      answer: i === 0 || i === 9 ? 'issue' : i === 14 ? 'na' : 'ok',
      note: i === 0 ? 'Teller 2 short by 2,000 birr' : i === 9 ? 'Camera at the back door not recording' : null,
    })),
  );
  await trx('visits').insert({
    bank_id: bankId,
    org_unit_id: by('Branch 12'),
    visitor_id: dir.id,
    template_id: tpl.id,
    items: JSON.stringify(items),
    planned_date: day(0),
    note: 'Deposit gap: meet the top 5 depositors',
  });

  await trx('audit_findings').insert([
    {
      bank_id: bankId,
      org_unit_id: by('Branch 11'),
      created_by: am.id,
      finding: 'Cash count difference of 2,000 birr at teller 2',
      source: 'own_visit',
      severity: 'high',
      responsible_id: bm.id,
      due_date: day(1),
      status: 'in_progress',
      visit_id: done.id,
    },
    {
      bank_id: bankId,
      org_unit_id: by('Branch 11'),
      created_by: dir.id,
      finding: 'KYC files incomplete for 14 new accounts',
      source: 'internal_audit',
      severity: 'medium',
      responsible_id: bm.id,
      due_date: day(-4),
    },
    {
      bank_id: bankId,
      org_unit_id: by('Branch 21'),
      created_by: dir.id,
      finding: 'Late reporting of large cash transactions',
      source: 'regulator',
      severity: 'high',
      due_date: day(-20),
      status: 'closed',
      closing_note: 'Reports submitted; staff retrained',
      closed_at: new Date(),
    },
  ]);

  await trx('key_customers').insert([
    {
      bank_id: bankId,
      org_unit_id: by('Branch 11'),
      owner_id: dir.id,
      name: 'Hawassa Coffee Union',
      phone: '+251 46 220 1100',
      relationship: 'both',
      last_contact_date: day(-40),
      next_contact_date: day(-2),
      note: 'Biggest depositor in Area 1',
    },
    {
      bank_id: bankId,
      org_unit_id: by('Branch 12'),
      owner_id: dir.id,
      name: 'Lake Side Hotel',
      phone: '+251 91 600 2200',
      relationship: 'borrower',
      last_contact_date: day(-10),
      next_contact_date: day(20),
    },
    {
      bank_id: bankId,
      org_unit_id: by('Branch 21'),
      owner_id: dir.id,
      name: 'Sidama Farmers Cooperative',
      phone: '+251 46 331 4400',
      relationship: 'depositor',
      next_contact_date: day(0),
    },
    {
      bank_id: bankId,
      org_unit_id: by('Branch 11'),
      owner_id: bm.id,
      name: 'Tabor Ceramics',
      phone: '+251 91 123 4567',
      relationship: 'depositor',
      next_contact_date: day(7),
    },
  ]);

  await trx('staff_records').insert([
    {
      bank_id: bankId,
      author_id: dir.id,
      employee_user_id: bm.id,
      employee_name: bm.fullName,
      type: 'mistake',
      what_happened: 'Weekly cash report sent two days late, second time this month',
      event_date: day(-12),
      action_taken: 'advice',
      status: 'open',
      follow_up_date: day(0),
    },
    {
      bank_id: bankId,
      author_id: dir.id,
      employee_user_id: bm.id,
      employee_name: bm.fullName,
      type: 'good_work',
      what_happened: 'Brought in 18 million birr new deposits from the coffee union',
      event_date: day(-5),
    },
    {
      bank_id: bankId,
      author_id: dir.id,
      employee_user_id: sup.id,
      employee_name: sup.fullName,
      type: 'note',
      what_happened: 'Ready for a branch manager role; give her the Branch 13 acting assignment',
      event_date: day(-3),
    },
  ]);
}

/** Demo communication: SMS in test mode (nothing really sent), VIPs, team group messages and one past broadcast. */
export async function seedDemoCommunication(trx: Trx, bankId: string) {
  if (await trx('broadcasts').where('bank_id', bankId).first('id')) return;
  const user = async (email: string) => (await trx('users').where('email', email).first('id', 'full_name'))!;
  const dir = await user('regional.director@demo.bank');
  const am = await user('area.manager@demo.bank');
  const bm = await user('branch.manager@demo.bank');
  await trx('users').where('id', bm.id).update({ phone: '+251911000111' });
  await trx('users').where('id', am.id).update({ phone: '+251911000222' });
  await trx('integrations')
    .insert({ bank_id: bankId, kind: 'sms', provider: 'test', config_enc: encryptJson({ provider: 'test' }) })
    .onConflict(['bank_id', 'kind'])
    .ignore();
  await trx('contacts').insert([
    {
      bank_id: bankId,
      kind: 'vip',
      name: 'Office of the CEO',
      phone: '+251911500001',
      title: 'Chief Executive Officer',
      consent_at: new Date(Date.now() - 30 * 86400000),
      consent_method: 'written',
      created_by: dir.id,
    },
    {
      bank_id: bankId,
      kind: 'vip',
      name: 'VP Retail Banking',
      phone: '+251911500002',
      title: 'Vice President',
      consent_at: new Date(Date.now() - 12 * 86400000),
      consent_method: 'verbal',
      created_by: dir.id,
    },
    {
      bank_id: bankId,
      kind: 'vip',
      name: 'VP Credit',
      phone: '+251911500003',
      title: 'Vice President',
      note: 'Ask for consent at the next meeting',
      created_by: dir.id,
    },
  ]);
  await ensureTeamChannels(trx, bankId);
  const ch = async (name: string) => (await trx('channels').where({ bank_id: bankId, kind: 'team', name }).first('id')).id;
  const region = await ch('South Region');
  const area1 = await ch('Area 1');
  const ago = (min: number) => new Date(Date.now() - min * 60000);
  await trx('messages').insert([
    {
      bank_id: bankId,
      channel_id: region,
      sender_user_id: dir.id,
      body: 'Good morning all. Quarter-end is in 2 weeks: please push deposit mobilization this week.',
      sent_at: ago(300),
    },
    {
      bank_id: bankId,
      channel_id: region,
      sender_user_id: am.id,
      body: 'Area 1 is at 96% of the deposit plan. Branch 12 is behind; I am visiting on Thursday.',
      sent_at: ago(240),
    },
    {
      bank_id: bankId,
      channel_id: area1,
      sender_user_id: am.id,
      body: 'Branch managers: send me your top 5 depositors list by tomorrow noon.',
      sent_at: ago(120),
    },
    { bank_id: bankId, channel_id: area1, sender_user_id: bm.id, body: 'Branch 11 list sent by email.', sent_at: ago(90) },
  ]);
  const [b] = await trx('broadcasts')
    .insert({
      bank_id: bankId,
      sender_id: dir.id,
      message: 'Reminder: quarter-end deposit campaign starts Monday. Branch managers report daily figures by 5 pm.',
      channels: ['app', 'sms'],
      target: JSON.stringify({ type: 'role', roleKey: 'branch_manager' }),
      target_label: 'All Branch Managers · South Region',
      recipient_count: 1,
      sms_count: 1,
      created_at: ago(60 * 26),
    })
    .returning('id');
  await trx('broadcast_deliveries').insert([
    { bank_id: bankId, broadcast_id: b.id, channel: 'app', user_id: bm.id, name: bm.fullName, status: 'sent' },
    {
      bank_id: bankId,
      broadcast_id: b.id,
      channel: 'sms',
      user_id: bm.id,
      name: bm.fullName,
      address: '+251911000111',
      status: 'sent',
      error: 'Test mode: not really sent',
    },
  ]);
}

/** A morning at the regional office gate: one visitor checked in with an appointment, one walk-in waiting, one expected later. */
export async function seedDemoVisitors(trx: Trx, bankId: string) {
  if (await trx('visitor_visits').where('bank_id', bankId).first('id')) return;
  const dir = await trx('users').where({ bank_id: bankId, role_key: 'regional_director' }).first('id', 'org_unit_id');
  const gate = await trx('users').where({ bank_id: bankId, role_key: 'reception' }).first('id', 'org_unit_id');
  const asst = await trx('users').where({ bank_id: bankId, role_key: 'assistant' }).first('id');
  if (!dir || !gate) return;
  const cases = await caseTypesOf(trx, bankId);
  const caseId = (n: string) => cases.find((c) => c.name === n)?.id ?? null;
  const today = todayIn('Africa/Addis_Ababa');
  const at = (h: number, m = 0) => new Date(`${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+03:00`);
  const appt = (h: number, m: number, name: string, phone: string, subject: string, c: string) =>
    trx('appointments')
      .insert({
        bank_id: bankId,
        owner_id: dir.id,
        title: subject,
        type: 'work',
        starts_at: at(h, m),
        people: name,
        agenda: JSON.stringify([]),
        visitor_name: name,
        visitor_phone: phone,
        case_type_id: caseId(c),
        booked_by: asst?.id ?? null,
      })
      .returning('id');
  const [a1] = await appt(9, 30, 'Almaz Tesfaye', '+251911223344', 'Loan for a coffee export business', 'Loan request');
  await appt(15, 0, 'Yonas Girma', '+251922334455', 'New branch site proposal', 'Business proposal');
  const visit = (o: Record<string, unknown>) =>
    trx('visitor_visits').insert({ bank_id: bankId, unit_id: gate.org_unit_id, host_id: dir.id, registered_by: gate.id, visit_date: today, ...o });
  await visit({
    appointment_id: a1.id,
    name: 'Almaz Tesfaye',
    phone: '+251911223344',
    case_type_id: caseId('Loan request'),
    status: 'queued',
    queue_no: 2,
    arrived_at: at(9, 20),
    accepted_at: at(9, 20),
  });
  await visit({
    name: 'Dawit Bekele',
    phone: '+251933445566',
    case_type_id: caseId('Complaint'),
    purpose: 'Transfer to Dilla branch not received',
    status: 'waiting',
    arrived_at: at(9, 40),
  });
  await visit({
    name: 'Selam Haile',
    phone: '+251944556677',
    case_type_id: caseId('Account problem'),
    status: 'done',
    queue_no: 1,
    arrived_at: at(8, 30),
    accepted_at: at(8, 35),
    called_at: at(8, 50),
    started_at: at(8, 52),
    ended_at: at(9, 5),
  });
}

/** A CEO meeting note shared with the area manager, and a few of the director's own contacts with follow-ups. */
export async function seedDemoSharing(trx: Trx, bankId: string) {
  if (await trx('note_shares').where('bank_id', bankId).first('note_id')) return;
  const dir = await trx('users').where({ bank_id: bankId, role_key: 'regional_director' }).first('id');
  const am = await trx('users').where({ bank_id: bankId, role_key: 'area_manager' }).orderByRaw("email = 'area.manager@demo.bank' DESC").first('id');
  const asst = await trx('users').where({ bank_id: bankId, role_key: 'assistant' }).first('id');
  if (!dir) return;
  const [n] = await trx('notes')
    .insert({
      bank_id: bankId,
      owner_id: dir.id,
      type: 'meeting',
      title: 'Quarterly review with the CEO',
      source: 'CEO',
      attendees: 'CEO, VP Operations, all regional directors',
      agenda: ['Deposit mobilisation', 'Loan quality and recovery', 'Digital banking uptake'],
      decisions: ['Each area sends a loan recovery plan by Friday', 'Branches below 80% of deposit plan get a visit this month'],
      body: 'South Region deposits at 92% of plan. Recovery is the priority for the next quarter. The CEO asked for weekly progress on the 5 weakest branches.',
      tags: ['ceo', 'q2'],
    })
    .returning('id');
  const share = [
    am && { note_id: n.id, user_id: am.id, bank_id: bankId, can_edit: false, shared_by: dir.id },
    asst && { note_id: n.id, user_id: asst.id, bank_id: bankId, can_edit: true, shared_by: dir.id },
  ].filter(Boolean);
  if (share.length) await trx('note_shares').insert(share);
  const today = todayIn('Africa/Addis_Ababa');
  const c = (name: string, phone: string, organisation: string, title: string, tags: string[], followUpOn: string | null, followUpNote: string | null) => ({
    bank_id: bankId,
    kind: 'personal',
    owner_id: dir.id,
    created_by: dir.id,
    name,
    phone,
    organisation,
    title,
    tags,
    follow_up_on: followUpOn,
    follow_up_note: followUpNote,
  });
  await trx('contacts').insert([
    c('Ato Bekele Mulugeta', '+251911223300', 'Sidama Coffee Farmers Union', 'General Manager', ['coffee', 'exporter'], today, 'Call about the export loan'),
    c(
      'W/ro Hirut Desta',
      '+251916554433',
      'Hawassa City Administration',
      'Head of Trade Office',
      ['government'],
      addDays(today, 3),
      'Invite to the branch opening',
    ),
    c('Dr. Samuel Tadesse', '+251913778899', 'Hawassa University', 'Vice President', ['university', 'payroll'], null, null),
  ]);
}

/** Phone check-in, a few profiles, a leave request waiting for the branch manager and today's attendance at Branch 11. */
export async function seedDemoPeople(trx: Trx, bankId: string) {
  if (await trx('employee_profiles').where('bank_id', bankId).first('user_id')) return;
  await trx('people_settings')
    .insert({ bank_id: bankId, attendance_methods: ['phone', 'supervisor'] })
    .onConflict('bank_id')
    .ignore();
  const types = await leaveTypesOf(trx, bankId);
  const annual = types.find((t) => t.name === 'Annual leave');
  const by = (role: string) =>
    trx('users').where({ bank_id: bankId, role_key: role }).orderByRaw("email LIKE '%@demo.bank' DESC, created_at").first('id', 'org_unit_id');
  const officer = await by('branch_officer');
  const sup = await by('branch_supervisor');
  const bm = await by('branch_manager');
  if (!officer || !annual) return;
  const nos: [any, string, string][] = [
    [officer, 'AW-1101', '2019-02-01'],
    [sup, 'AW-1102', '2016-09-12'],
    [bm, 'AW-1001', '2012-07-08'],
  ];
  for (const [u, no, start] of nos)
    if (u) await trx('employee_profiles').insert({ user_id: u.id, bank_id: bankId, employee_no: no, start_date: start }).onConflict('user_id').ignore();
  const today = todayIn('Africa/Addis_Ababa');
  const mon = addDays(today, ((8 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7 || 7) + 7);
  await trx('leave_requests').insert({
    bank_id: bankId,
    user_id: officer.id,
    leave_type_id: annual.id,
    start_date: mon,
    end_date: addDays(mon, 4),
    days: 5,
    reason: 'Family visit in Dilla',
    status: 'pending',
    manager_id: bm?.id ?? null,
  });
  const at = (h: number, m: number) => new Date(`${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+03:00`);
  if (sup)
    await trx('attendance')
      .insert({ bank_id: bankId, user_id: sup.id, work_date: today, check_in: at(8, 22), status: 'present', method: 'phone' })
      .onConflict(['user_id', 'work_date'])
      .ignore();
  if (bm)
    await trx('attendance')
      .insert({ bank_id: bankId, user_id: bm.id, work_date: today, check_in: at(8, 51), status: 'late', method: 'phone' })
      .onConflict(['user_id', 'work_date'])
      .ignore();
}

/** Branch managers scored on the branch data and people served; branch officers on their own monthly KPIs, with targets set. */
export async function seedDemoPerformance(trx: Trx, bankId: string) {
  if (await trx('pms_position_kpis').where('bank_id', bankId).first('kpi_id')) return;
  const kpis = await kpisOf(trx, bankId);
  const k = (key: string) => kpis.find((x) => x.key === key);
  const add = async (label: string, unit: string, aggregate: string, higher = true) => {
    const found = kpis.find((x) => x.label === label);
    if (found) return found.id;
    const [r] = await trx('kpi_definitions')
      .insert({
        bank_id: bankId,
        key: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        label,
        unit,
        higher_is_better: higher,
        source: 'manual',
        aggregate,
        sort_order: 100,
      })
      .returning('id');
    return r.id as string;
  };
  const accounts = await add('Accounts opened', 'count', 'sum');
  const complaints = await add('Customer complaints', 'count', 'sum', false);
  const set = async (role: string, items: [string | undefined, number][]) => {
    const ok = items.filter(([id]) => id) as [string, number][];
    await trx('pms_position_kpis').where({ bank_id: bankId, role_key: role }).del();
    await trx('pms_position_kpis').insert(ok.map(([id, w], i) => ({ bank_id: bankId, role_key: role, kpi_id: id, weight: w, sort_order: i })));
  };
  await set('branch_manager', [
    [k('deposits')?.id, 35],
    [k('loans')?.id, 25],
    [k('npl_ratio')?.id, 20],
    [k('people_served')?.id, 20],
  ]);
  await set('branch_officer', [
    [accounts, 50],
    [complaints, 20],
    [k('tasks_on_time')?.id, 15],
    [k('attendance')?.id, 15],
  ]);
  const today = todayIn('Africa/Addis_Ababa');
  const period = periodOf(today, await pmsSettingsOf(trx, bankId));
  const officer = await trx('users').where({ bank_id: bankId, role_key: 'branch_officer' }).orderByRaw("email LIKE '%@demo.bank' DESC").first('id');
  if (!officer) return;
  await trx('pms_targets')
    .insert([
      { bank_id: bankId, user_id: officer.id, kpi_id: accounts, period_key: period.key, target: 240 },
      { bank_id: bankId, user_id: officer.id, kpi_id: complaints, period_key: period.key, target: 6 },
    ])
    .onConflict(['user_id', 'kpi_id', 'period_key'])
    .ignore();
  const months = period.months.filter((m) => m <= today.slice(0, 7));
  for (const [i, m] of months.entries())
    await trx('pms_results')
      .insert([
        { bank_id: bankId, user_id: officer.id, kpi_id: accounts, month: m, value: 34 + i * 3, status: i === months.length - 1 ? 'submitted' : 'confirmed' },
        {
          bank_id: bankId,
          user_id: officer.id,
          kpi_id: complaints,
          month: m,
          value: i % 3 === 0 ? 2 : 1,
          status: i === months.length - 1 ? 'submitted' : 'confirmed',
        },
      ])
      .onConflict(['user_id', 'kpi_id', 'month'])
      .ignore();
}

/** Two projects of the regional director: a digital banking campaign (at risk) and a new branch opening. */
export async function seedDemoProjects(trx: Trx, bankId: string) {
  if (await trx('projects').where('bank_id', bankId).first('id')) return;
  const by = (role: string) => trx('users').where({ bank_id: bankId, role_key: role }).orderByRaw("email LIKE '%@demo.bank' DESC").first('id', 'org_unit_id');
  const dir = await by('regional_director');
  const am = await by('area_manager');
  const bm = await by('branch_manager');
  if (!dir) return;
  const today = todayIn('Africa/Addis_Ababa');
  const [p1] = await trx('projects')
    .insert({
      bank_id: bankId,
      name: 'Digital banking campaign',
      goal: '5,000 new mobile banking users in the South Region by June',
      owner_id: dir.id,
      org_unit_id: dir.org_unit_id,
      start_date: addDays(today, -45),
      end_date: addDays(today, 120),
      budget: 350000,
      spent: 140000,
      priority: 'high',
      created_by: dir.id,
    })
    .returning('id');
  const [p2] = await trx('projects')
    .insert({
      bank_id: bankId,
      name: 'Open Yirgalem branch',
      goal: 'Branch ready and staffed',
      owner_id: am?.id ?? dir.id,
      org_unit_id: am?.org_unit_id ?? dir.org_unit_id,
      start_date: addDays(today, -20),
      end_date: addDays(today, 70),
      budget: 1200000,
      spent: 180000,
      created_by: dir.id,
    })
    .returning('id');
  await trx('project_milestones').insert([
    { project_id: p1.id, bank_id: bankId, title: 'Train branch staff on the app', due_date: addDays(today, -20), done_at: addDays(today, -22), sort_order: 0 },
    { project_id: p1.id, bank_id: bankId, title: 'Market days in 5 towns', due_date: addDays(today, -3), sort_order: 1 },
    { project_id: p1.id, bank_id: bankId, title: 'University payroll sign-up', due_date: addDays(today, 30), sort_order: 2 },
    { project_id: p1.id, bank_id: bankId, title: 'Review results with the CEO', due_date: addDays(today, 115), sort_order: 3 },
    { project_id: p2.id, bank_id: bankId, title: 'Lease signed', due_date: addDays(today, -10), done_at: addDays(today, -12), sort_order: 0 },
    { project_id: p2.id, bank_id: bankId, title: 'Fit-out and security', due_date: addDays(today, 40), sort_order: 1 },
  ]);
  const members = [am, bm].filter(Boolean).map((u: any) => ({ project_id: p1.id, user_id: u.id, bank_id: bankId, role: 'member' }));
  if (members.length) await trx('project_members').insert(members);
  await trx('project_updates').insert([
    {
      project_id: p1.id,
      bank_id: bankId,
      user_id: am?.id ?? dir.id,
      body: 'Market day in Hawassa: 380 sign-ups. Dilla and Wondo Genet next week.',
      spent_add: 40000,
      created_at: addDays(today, -4),
    },
    { project_id: p1.id, bank_id: bankId, user_id: dir.id, body: 'Staff training finished in all 12 branches.', created_at: addDays(today, -21) },
  ]);
}

/** Approval requests: one waiting for the director, one for the area manager, one approved, one sent back. */
export async function seedDemoApprovals(trx: Trx, bankId: string) {
  if (await trx('approval_requests').where('bank_id', bankId).first('id')) return;
  // The demo sign-ins, so each of them finds requests in their own boxes.
  const by = (email: string) => trx('users').where({ bank_id: bankId, email }).first('id', 'org_unit_id');
  const dir = await by('regional.director@demo.bank');
  const am = await by('area.manager@demo.bank');
  const bm = await by('branch.manager@demo.bank');
  const bo = await by('branch.officer@demo.bank');
  if (!dir || !am || !bm || !bo) return;
  const types = await typesOf(trx, bankId);
  const type = (k: string) => types.find((t) => t.key === k)!.id;
  const ago = (h: number) => new Date(Date.now() - h * 3600_000);
  const add = async (
    t: string,
    from: any,
    title: string,
    amount: number | null,
    details: string,
    status: string,
    steps: [string, string, string | null][],
    hours: number,
  ) => {
    const [r] = await trx('approval_requests')
      .insert({
        bank_id: bankId,
        type_id: type(t),
        title,
        amount,
        details,
        requested_by: from.id,
        org_unit_id: from.org_unit_id ?? from.orgUnitId,
        status,
        created_at: ago(hours),
        updated_at: ago(hours / 2),
        decided_at: ['approved', 'rejected'].includes(status) ? ago(hours / 2) : null,
      })
      .returning('id');
    for (const [i, [who, st, comment]] of steps.entries())
      await trx('approval_steps').insert({
        request_id: r.id,
        bank_id: bankId,
        step_no: i + 1,
        approver_id: who,
        status: st,
        comment,
        decided_at: ['approved', 'rejected', 'returned'].includes(st) ? ago(hours - 2 - i) : null,
      });
  };
  await add(
    'purchase',
    bm,
    'Standby generator for Hawassa branch',
    85000,
    'The old generator failed twice this month; two quotations attached at the branch.',
    'pending',
    [
      [am.id, 'approved', 'Needed before the rainy season'],
      [dir.id, 'pending', null],
    ],
    30,
  );
  await add('travel', am, 'Field visit to Dilla and Yirgachefe branches', 12000, '3 days, with the credit officer.', 'pending', [[dir.id, 'pending', null]], 5);
  await add('expense', bo, 'Taxi and lunch for the market day', 1800, '', 'pending', [[bm.id, 'pending', null]], 20);
  await add('training', bm, 'Customer service training for 6 tellers', 24000, '', 'approved', [[am.id, 'approved', null]], 120);
  await add('expense', bm, 'Branch signage repair', 6500, '', 'returned', [[am.id, 'returned', 'Please attach the receipt']], 48);
}

/** This year's budget for the demo area and its branches, with spending (one line close to its limit). */
export async function seedDemoBudget(trx: Trx, bankId: string) {
  if (await trx('expenses').where('bank_id', bankId).first('id')) return;
  const am = await trx('users').where({ bank_id: bankId, email: 'area.manager@demo.bank' }).first('id', 'org_unit_id');
  const bo = await trx('users').where({ bank_id: bankId, email: 'branch.officer@demo.bank' }).first('id', 'org_unit_id');
  if (!am?.orgUnitId || !bo) return;
  const s = await budgetSettings(trx, bankId);
  const fy = fiscalYearOf(todayIn('Africa/Addis_Ababa'), s);
  const cats = await categoriesOf(trx, bankId);
  const c = (name: string) => cats.find((x) => x.name === name)!.id;
  const area = await trx('org_units').where('id', am.orgUnitId).first('path');
  const branches = await trx('org_units')
    .where('bank_id', bankId)
    .whereRaw('path <@ ?', [area.path])
    .whereNot('id', am.orgUnitId)
    .orderBy('name')
    .limit(12)
    .select('id');
  const plan: [string, number][] = [
    ['Office supplies and stationery', 60000],
    ['Fuel and transport', 90000],
    ['Repairs and maintenance', 120000],
    ['Marketing and events', 80000],
    ['Hospitality', 25000],
  ];
  const lines: any[] = [];
  for (const [n, b] of branches.entries())
    for (const [name, amount] of plan)
      lines.push({ bank_id: bankId, org_unit_id: b.id, fiscal_year: fy.key, category_id: c(name), amount: amount + (n % 3) * 10000 });
  for (const [name, amount] of [
    ['Travel and per diem', 300000],
    ['Training', 250000],
    ['Marketing and events', 200000],
  ] as const)
    lines.push({ bank_id: bankId, org_unit_id: am.orgUnitId, fiscal_year: fy.key, category_id: c(name), amount });
  await trx('budget_lines').insert(lines).onConflict(['org_unit_id', 'fiscal_year', 'category_id']).ignore();
  // Spending so far: about 40% across the board, and fuel at the officer's branch near its limit.
  const from = fy.from;
  const today = todayIn('Africa/Addis_Ababa');
  const days = Math.max(1, Math.round((Date.parse(today) - Date.parse(from)) / 86400000));
  const on = (k: number) => new Date(Date.parse(from) + ((k * 37) % days) * 86400000).toISOString().slice(0, 10);
  const what: Record<string, string[]> = {
    'Office supplies and stationery': ['Paper and toner', 'Deposit slips printing'],
    'Fuel and transport': ['Fuel for the branch car', 'Taxi to the area office'],
    'Repairs and maintenance': ['Air conditioner repair', 'Generator service'],
    'Marketing and events': ['Market day banners', 'Diaspora account promotion'],
    Hospitality: ['Customer meeting tea and coffee'],
  };
  const ex: any[] = [];
  let k = 0;
  for (const [n, b] of branches.entries())
    for (const [name, amount] of plan) {
      const share = b.id === bo.orgUnitId && name === 'Fuel and transport' ? 0.92 : 0.25 + ((n + k) % 4) * 0.1;
      const total = Math.round((amount + (n % 3) * 10000) * share);
      const list = what[name]!;
      for (const [j, d] of list.entries())
        ex.push({
          bank_id: bankId,
          org_unit_id: b.id,
          category_id: c(name),
          fiscal_year: fy.key,
          amount: Math.round(total / list.length),
          spent_on: on(++k),
          description: d,
          status: 'approved',
          created_by: b.id === bo.orgUnitId ? bo.id : am.id,
          decided_at: new Date(),
          vendor: j ? null : 'Hawassa suppliers',
        });
    }
  await trx('expenses').insert(ex);
}

/** The demo branch's equipment: a laptop given to the officer, a generator due for service, an ATM not working. */
export async function seedDemoAssets(trx: Trx, bankId: string) {
  if (await trx('assets').where('bank_id', bankId).first('id')) return;
  const by = (email: string) => trx('users').where({ bank_id: bankId, email }).first('id', 'org_unit_id');
  const bm = await by('branch.manager@demo.bank');
  const bo = await by('branch.officer@demo.bank');
  const am = await by('area.manager@demo.bank');
  if (!bm?.orgUnitId || !bo || !am?.orgUnitId) return;
  const cats = await assetCategories(trx, bankId);
  const c = (name: string) => cats.find((x) => x.name === name)!.id;
  const today = todayIn('Africa/Addis_Ababa');
  let n = (await trx('assets').where('bank_id', bankId).count('* as n').first())?.n ?? 0;
  const tag = () => `A-${String(Number((n = Number(n) + 1))).padStart(5, '0')}`;
  const items: any[] = [
    {
      name: 'Standby generator 30 kVA',
      category_id: c('Generators and power'),
      org_unit_id: bm.orgUnitId,
      serial_no: 'PK-30-7781',
      model: 'Perkins 1103',
      purchase_date: '2023-03-14',
      purchase_cost: 620000,
      next_service_on: addDays(today, -4),
    },
    {
      name: 'ATM — main entrance',
      category_id: c('ATMs and cash equipment'),
      org_unit_id: bm.orgUnitId,
      serial_no: 'NCR-66-1902',
      model: 'NCR SelfServ 22e',
      purchase_date: '2022-08-01',
      purchase_cost: 1450000,
      condition: 'broken',
      next_service_on: addDays(today, 40),
    },
    {
      name: 'Laptop HP EliteBook 840',
      category_id: c('Computers and printers'),
      org_unit_id: bm.orgUnitId,
      holder_id: bo.id,
      serial_no: '5CG2231XYZ',
      purchase_date: '2025-02-20',
      purchase_cost: 98000,
      warranty_until: addDays(today, 200),
      next_service_on: addDays(today, 63),
    },
    {
      name: 'Laptop Lenovo ThinkPad T14',
      category_id: c('Computers and printers'),
      org_unit_id: bm.orgUnitId,
      holder_id: bm.id,
      serial_no: 'PF-3K9L2',
      purchase_date: '2024-06-11',
      purchase_cost: 105000,
      next_service_on: addDays(today, 5),
    },
    {
      name: 'Money counter Glory',
      category_id: c('ATMs and cash equipment'),
      org_unit_id: bm.orgUnitId,
      purchase_date: '2024-01-09',
      purchase_cost: 85000,
      next_service_on: addDays(today, 20),
    },
    {
      name: 'Air conditioner — banking hall',
      category_id: c('Air conditioners'),
      org_unit_id: bm.orgUnitId,
      purchase_date: '2021-05-02',
      purchase_cost: 72000,
      status: 'under_repair',
      condition: 'poor',
      next_service_on: addDays(today, 90),
    },
    {
      name: 'CCTV recorder 16 channels',
      category_id: c('Security equipment'),
      org_unit_id: bm.orgUnitId,
      purchase_date: '2023-11-30',
      purchase_cost: 54000,
      next_service_on: addDays(today, 70),
    },
    {
      name: 'Teller counter chairs (6)',
      category_id: c('Furniture'),
      org_unit_id: bm.orgUnitId,
      purchase_date: '2022-02-15',
      purchase_cost: 36000,
      condition: 'fair',
    },
    {
      name: 'Toyota Hilux double cab',
      category_id: c('Vehicles'),
      org_unit_id: am.orgUnitId,
      holder_id: am.id,
      serial_no: 'Plate 3-A12345',
      purchase_date: '2023-09-01',
      purchase_cost: 4800000,
      next_service_on: addDays(today, 12),
    },
    {
      name: 'Printer HP LaserJet M404',
      category_id: c('Computers and printers'),
      org_unit_id: am.orgUnitId,
      purchase_date: '2024-04-04',
      purchase_cost: 42000,
      status: 'in_store',
      next_service_on: addDays(today, 100),
    },
  ];
  const rows = await trx('assets')
    .insert(items.map((x) => ({ bank_id: bankId, tag: tag(), created_by: bm.id, ...x })))
    .returning(['id', 'name', 'holder_id']);
  const ev: any[] = rows.map((r: any) => ({ bank_id: bankId, asset_id: r.id, kind: 'created', user_id: bm.id, at: addDays(today, -60) }));
  const find = (name: string) => rows.find((r: any) => r.name === name)!.id;
  ev.push({
    bank_id: bankId,
    asset_id: find('Laptop HP EliteBook 840'),
    kind: 'assigned',
    details: JSON.stringify({ to: 'Demo Officer' }),
    user_id: bm.id,
    at: addDays(today, -50),
  });
  ev.push({
    bank_id: bankId,
    asset_id: find('ATM — main entrance'),
    kind: 'fault',
    body: 'Card reader rejects every card since this morning',
    user_id: bo.id,
    at: addDays(today, -1),
  });
  ev.push({
    bank_id: bankId,
    asset_id: find('Air conditioner — banking hall'),
    kind: 'fault',
    body: 'Not cooling; compressor noise',
    cost: 9500,
    user_id: bo.id,
    at: addDays(today, -9),
  });
  ev.push({ bank_id: bankId, asset_id: find('Air conditioner — banking hall'), kind: 'repair_approved', cost: 9500, user_id: bm.id, at: addDays(today, -8) });
  ev.push({
    bank_id: bankId,
    asset_id: find('Standby generator 30 kVA'),
    kind: 'service',
    body: 'Oil, filters and battery check',
    cost: 4200,
    user_id: bm.id,
    at: addDays(today, -95),
  });
  await trx('asset_events').insert(ev);
}

/** A one-page PDF with a title and a few lines, for the demo documents. */
function demoPdf(title: string, lines: string[]) {
  const esc = (t: string) => t.replace(/[()\\]/g, (c) => `\\${c}`);
  const text = [`BT /F1 18 Tf 60 760 Td (${esc(title)}) Tj ET`, ...lines.map((l, i) => `BT /F1 11 Tf 60 ${720 - i * 18} Td (${esc(l)}) Tj ET`)].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** Demo documents: a circular for the area to confirm, a published procedure, a form, and a policy waiting for sign-off. */
export async function seedDemoDocuments(trx: Trx, bankId: string) {
  if (await trx('documents').where('bank_id', bankId).first('id')) return;
  const by = (email: string) => trx('users').where({ bank_id: bankId, email }).first('id', 'org_unit_id');
  const dir = await by('regional.director@demo.bank');
  const am = await by('area.manager@demo.bank');
  const admin = await by('bank.admin@demo.bank');
  if (!dir || !am?.orgUnitId || !admin) return;
  const kinds = await documentTypes(trx, bankId);
  const k = (n: string) => kinds.find((x) => x.name === n)!;
  const file = async (owner: string, name: string, title: string, lines: string[]) => {
    const data = demoPdf(title, lines);
    const id = randomUUID();
    const key = `${bankId}/${id}`;
    await storage.put(key, data);
    await trx('files').insert({
      id,
      bank_id: bankId,
      owner_id: owner,
      is_private: true,
      storage_key: key,
      file_name: name,
      mime_type: 'application/pdf',
      size_bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    });
    return id;
  };
  const add = async (o: {
    owner: any;
    kind: string;
    title: string;
    ref?: string;
    desc?: string;
    audience: 'all' | 'units';
    units?: string[];
    status: string;
    days: number;
    tags?: string[];
    lines: string[];
    v2?: string;
  }) => {
    const t = k(o.kind);
    const [d] = await trx('documents')
      .insert({
        bank_id: bankId,
        type_id: t.id,
        title: o.title,
        description: o.desc ?? null,
        reference_no: o.ref ?? null,
        org_unit_id: o.owner.orgUnitId,
        audience: o.audience,
        unit_ids: o.units ?? [],
        must_confirm: t.mustConfirm,
        status: o.status,
        version: o.v2 ? 2 : 1,
        tags: o.tags ?? [],
        created_by: o.owner.id,
        created_at: new Date(Date.now() - o.days * 86400000),
        updated_at: new Date(Date.now() - o.days * 86400000),
        published_at: o.status === 'published' ? new Date(Date.now() - o.days * 86400000) : null,
      })
      .returning('id');
    await trx('document_versions').insert({
      bank_id: bankId,
      document_id: d.id,
      version: 1,
      file_id: await file(o.owner.id, `${o.title}.pdf`, o.title, o.lines),
      uploaded_by: o.owner.id,
    });
    if (o.v2)
      await trx('document_versions').insert({
        bank_id: bankId,
        document_id: d.id,
        version: 2,
        file_id: await file(o.owner.id, `${o.title} v2.pdf`, o.title, [...o.lines, o.v2]),
        note: o.v2,
        uploaded_by: o.owner.id,
      });
    return d.id as string;
  };
  await add({
    owner: am,
    kind: 'Circular',
    title: 'Cash limits for branches',
    ref: 'AR1/045/2026',
    desc: 'New vault and teller cash limits from 1 January.',
    audience: 'units',
    units: [am.orgUnitId],
    status: 'published',
    days: 2,
    tags: ['cash', 'vault'],
    lines: ['Vault limit: 5,000,000 ETB per branch.', 'Teller limit: 500,000 ETB.', 'Excess cash goes to the area office daily.'],
    v2: 'Vault limit raised for grade 1 branches',
  });
  await add({
    owner: dir,
    kind: 'Procedure',
    title: 'Handling customer complaints',
    ref: 'SR/PRC/012',
    desc: 'Steps from receiving a complaint to closing it within 5 working days.',
    audience: 'all',
    status: 'published',
    days: 30,
    tags: ['complaints', 'customers'],
    lines: ['1. Record the complaint the same day.', '2. Acknowledge to the customer within 24 hours.', '3. Resolve or escalate within 5 working days.'],
  });
  await add({
    owner: admin,
    kind: 'Form',
    title: 'Account opening form (individual)',
    audience: 'all',
    status: 'published',
    days: 60,
    tags: ['accounts', 'forms'],
    lines: ['Full name, phone, address, ID type.', 'Signature specimen.'],
  });
  await add({
    owner: am,
    kind: 'Report',
    title: 'Area 1 — market day results',
    audience: 'units',
    units: [am.orgUnitId],
    status: 'draft',
    days: 1,
    lines: ['Hawassa: 380 sign-ups', 'Dilla: 210 sign-ups'],
  });
}

/** Demo complaints and incidents at the demo branch: open, one overdue, one confidential, some resolved. */
export async function seedDemoCases(trx: Trx, bankId: string) {
  if (await trx('cases').where('bank_id', bankId).first('id')) return;
  const by = (email: string) => trx('users').where({ bank_id: bankId, email }).first('id', 'org_unit_id');
  const bm = await by('branch.manager@demo.bank');
  const bo = await by('branch.officer@demo.bank');
  if (!bm?.orgUnitId || !bo) return;
  const cats = await caseCategories(trx, bankId);
  const c = (n: string) => cats.find((x) => x.name === n)!;
  const today = todayIn('Africa/Addis_Ababa');
  const year = today.slice(0, 4);
  const rows: [string, string, string, number, number, string, string | null, string | null][] = [
    // category, title, status, days ago, due in, severity, customer, resolution
    ['Long waiting or slow service', 'Waited almost 2 hours to withdraw', 'open', 1, 4, 'medium', 'Almaz Tesfaye', null],
    ['ATM or card problem', 'ATM kept the card at the main entrance', 'in_progress', 6, -1, 'high', 'Dawit Mekonnen', null],
    [
      'Account or transaction error',
      'Transfer to CBE account not received',
      'resolved',
      12,
      -7,
      'medium',
      'Sara Bekele',
      'Transfer had failed at the switch; reversed and sent again.',
    ],
    [
      'Mobile or internet banking',
      'Cannot log in to the mobile app',
      'closed',
      20,
      -15,
      'low',
      'Yohannes Girma',
      'PIN reset at the branch; customer logged in.',
    ],
    ['Staff behaviour', 'Teller was rude when asked about fees', 'open', 2, 3, 'medium', 'Hirut Alemu', null],
    [
      'System or network down',
      'Core banking down 9:10–10:05',
      'resolved',
      4,
      -1,
      'critical',
      null,
      'Network provider fixed the fibre cut; all transactions posted.',
    ],
    ['Cash shortage or excess', 'Teller 2 short by 2,000 ETB at closing', 'open', 0, 3, 'high', null, null],
  ];
  let n = { C: 0, I: 0 } as Record<string, number>;
  for (const [cat, title, status, ago, dueIn, severity, customer, resolution] of rows) {
    const k = c(cat);
    const p = k.kind === 'complaint' ? 'C' : 'I';
    n[p]! += 1;
    const created = addDays(today, -ago);
    const [row] = await trx('cases')
      .insert({
        bank_id: bankId,
        kind: k.kind,
        number: `${p}-${year}-${String(900 + n[p]!).padStart(4, '0')}`,
        category_id: k.id,
        title,
        org_unit_id: bm.orgUnitId,
        customer_name: customer,
        customer_phone: customer ? '+2519110000' + String(10 + n[p]!) : null,
        channel: 'in_person',
        severity,
        status,
        confidential: k.confidential,
        assigned_to: bm.id,
        due_on: addDays(created, ago + dueIn),
        resolution,
        resolved_at: resolution ? new Date(Date.parse(created) + 2 * 86400000) : null,
        reported_by: bo.id,
        created_at: new Date(`${created}T09:30:00+03:00`),
      })
      .returning('id');
    const ev: any[] = [{ bank_id: bankId, case_id: row.id, kind: 'created', user_id: bo.id, at: new Date(`${created}T09:30:00+03:00`) }];
    if (status !== 'open')
      ev.push({
        bank_id: bankId,
        case_id: row.id,
        kind: 'status',
        details: JSON.stringify({ to: 'in_progress' }),
        user_id: bm.id,
        at: new Date(`${created}T11:00:00+03:00`),
      });
    if (resolution)
      ev.push({ bank_id: bankId, case_id: row.id, kind: 'resolved', body: resolution, user_id: bm.id, at: new Date(Date.parse(created) + 2 * 86400000) });
    if (status === 'closed') ev.push({ bank_id: bankId, case_id: row.id, kind: 'closed', user_id: bm.id, at: new Date(Date.parse(created) + 3 * 86400000) });
    await trx('case_events').insert(ev);
  }
}

/** Demo knowledge base: a few published answers, a guide, a lesson, and one article waiting for the branch manager's review. */
export async function seedDemoKnowledge(trx: Trx, bankId: string) {
  if (await trx('kb_articles').where('bank_id', bankId).first('id')) return;
  const by = (email: string) => trx('users').where({ bank_id: bankId, email }).first('id', 'org_unit_id');
  const bm = await by('branch.manager@demo.bank');
  const bo = await by('branch.officer@demo.bank');
  const am = await by('area.manager@demo.bank');
  if (!bm || !bo || !am) return;
  const topics = await kbTopics(trx, bankId);
  const t = (n: string) => topics.find((x) => x.name === n)!.id;
  const rows: [any, string, string, string, string, string[], string, number, number][] = [
    [
      bo,
      'Cards and ATMs',
      'answer',
      'ATM kept the card: what do I tell the customer?',
      'Take the card number (last 4 digits), the time and the ATM location. Record a complaint (ATM or card problem). The card is released from the ATM by the ATM officer within 2 working days; the customer collects it at the branch with an ID. If the customer is travelling, offer a replacement card instead.',
      ['atm', 'card'],
      'published',
      34,
      12,
    ],
    [
      bm,
      'Mobile and internet banking',
      'guide',
      'How to reset a mobile banking PIN',
      '1. Check the customer ID and the registered phone.\n2. In the core system open Mobile banking > Customer > Reset PIN.\n3. The customer receives a one-time PIN by SMS.\n4. Ask the customer to log in at the counter and set a new PIN.\n5. Never ask for or write down the new PIN.',
      ['mobile', 'pin', 'password'],
      'published',
      51,
      19,
    ],
    [
      am,
      'Cash and vault',
      'lesson',
      'Count the vault twice at month end',
      'In June a 50,000 ETB difference at one branch took three days to find: a bundle was counted twice. Since then two people count the vault separately at month end and sign both sheets. No difference since.',
      ['vault', 'cash', 'month end'],
      'published',
      22,
      9,
    ],
    [
      bm,
      'Accounts and deposits',
      'answer',
      'Which ID is accepted to open an account?',
      "Kebele ID, the National ID (Fayda), a passport or a driving licence. For a minor, the parent or guardian opens the account with their ID and the child's birth certificate.",
      ['id', 'kyc', 'account opening'],
      'published',
      40,
      15,
    ],
    [
      bo,
      'Foreign exchange and remittance',
      'answer',
      'Customer asks why the remittance is not here yet',
      "Ask for the sender's name, the amount and the reference (MTCN or PIN). Check in the remittance system. If it shows as paid elsewhere, call the remittance desk at the area office before telling the customer.",
      ['remittance', 'western union'],
      'review',
      0,
      0,
    ],
  ];
  for (const [who, topic, kind, title, body, tags, status, views, helpful] of rows)
    await trx('kb_articles').insert({
      bank_id: bankId,
      topic_id: t(topic),
      kind,
      title,
      body,
      tags,
      status,
      org_unit_id: who.orgUnitId,
      author_id: who.id,
      reviewed_by: status === 'published' && who.id === bo.id ? bm.id : null,
      views,
      helpful,
      published_at: status === 'published' ? new Date(Date.now() - views * 3600_000) : null,
    });
}
