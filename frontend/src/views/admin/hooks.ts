import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { OrgUnit } from '../../models/types';
import type { Option } from '../../components/index';

export function useAdminMeta() {
  return useQuery({
    queryKey: ['admin-meta'],
    queryFn: () =>
      api<{
        data: {
          roleLabels: Record<string, string>;
          levelLabels: { level: number; label: string }[];
          positions: { id: string; name: string; baseRole: string }[];
          hiddenRoles: string[];
        };
      }>('/admin/meta').then((r) => r.data),
  });
}

export function useUnits() {
  return useQuery({ queryKey: ['units'], queryFn: () => api<{ items: OrgUnit[] }>('/admin/org-units').then((r) => r.items) });
}

/** Units in tree order (parent, then its children), with depth for indenting. */
export function treeOrder(units: OrgUnit[]): (OrgUnit & { depth: number })[] {
  const kids = new Map<string | null, OrgUnit[]>();
  for (const u of units) {
    const k = u.parentId ?? null;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k)!.push(u);
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  const out: (OrgUnit & { depth: number })[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const u of kids.get(parent) ?? []) {
      out.push({ ...u, depth });
      walk(u.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function unitOptions(units: OrgUnit[] | undefined, levelLabels: { level: number; label: string }[] | undefined, exclude?: string): Option[] {
  const label = (lvl: number) => levelLabels?.find((l) => l.level === lvl)?.label ?? `Level ${lvl}`;
  return treeOrder(units ?? [])
    .filter((u) => u.isActive && u.id !== exclude)
    .map((u) => ({ value: u.id, label: u.name, sub: `${label(u.level)}${u.code ? ` · ${u.code}` : ''}`, indent: u.depth }));
}
