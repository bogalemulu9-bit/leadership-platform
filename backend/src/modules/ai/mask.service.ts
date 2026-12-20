import type { Trx } from '../../db/knex';

// Before any text goes to an AI provider, names of people and customers, emails, phone and account-like
// numbers are replaced with placeholders such as [PERSON 2]; the answer is put back with the real names.

export interface Masker {
  mask(text: string): string;
  unmask(text: string): string;
  count(): number;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function buildMasker(trx: Trx, bankId: string): Promise<Masker> {
  const names: { name: string; kind: string }[] = [];
  const add = (rows: any[], col: string, kind: string) =>
    rows.forEach((r) => r[col] && String(r[col]).trim().length >= 3 && names.push({ name: String(r[col]).trim(), kind }));
  add(await trx('users').where('bank_id', bankId).select('full_name'), 'fullName', 'PERSON');
  add(await trx('contacts').where('bank_id', bankId).whereNull('deleted_at').select('name'), 'name', 'PERSON');
  add(await trx('key_customers').where('bank_id', bankId).whereNull('deleted_at').select('name'), 'name', 'CUSTOMER');
  add(await trx('watchlist_loans').where('bank_id', bankId).select('borrower_name'), 'borrowerName', 'CUSTOMER');
  // Longest first, so "Abebe Kebede Tesfaye" is replaced before "Abebe Kebede".
  names.sort((a, b) => b.name.length - a.name.length);
  const map = new Map<string, string>(); // placeholder -> real text
  const byReal = new Map<string, string>(); // lower real -> placeholder
  const counters: Record<string, number> = {};
  const token = (kind: string, real: string) => {
    const k = real.toLowerCase();
    if (byReal.has(k)) return byReal.get(k)!;
    counters[kind] = (counters[kind] ?? 0) + 1;
    const t = `[${kind} ${counters[kind]}]`;
    byReal.set(k, t);
    map.set(t, real);
    return t;
  };
  return {
    mask(text: string) {
      let out = text;
      for (const n of names) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(n.name)}(?![\\p{L}\\p{N}])`, 'giu'), (m) => token(n.kind, m));
      out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => token('EMAIL', m));
      out = out.replace(/(?<![\d])(?:\+?\d[\d\s-]{6,}\d)(?![\d])/g, (m) => ((m.match(/\d/g)?.length ?? 0) >= 10 ? token('NUMBER', m) : m));
      return out;
    },
    unmask(text: string) {
      let out = text;
      for (const [t, real] of map) out = out.split(t).join(real);
      return out;
    },
    count: () => map.size,
  };
}
