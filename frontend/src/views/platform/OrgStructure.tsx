import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { BANK_ROLE_KEYS, MAX_LEVELS, ORG_TEMPLATES, ORG_TYPE_LABELS, ORG_TYPES, type OrgType } from '@blp/shared';
import { api } from '../../models/api';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Card, EmptyState, Field, Icon, Loading, Row, Screen, Section, Select, Sheet, SwitchRow, Txt, useToast } from '../../components/index';

// Super Admin: shape each organisation (bank, government office, company…) its own way:
// what it is, the names of its structure levels, its positions, and its people.

export interface Position {
  id: string;
  name: string;
  baseRole: string;
  sortOrder: number;
}
export interface OrgFull {
  id: string;
  name: string;
  orgType: OrgType;
  roleLabels: Record<string, string>;
  hiddenRoles: string[];
  levelLabels: { level: number; label: string }[];
  positions: Position[];
}

const confirm = (title: string, text: string, ok: string) =>
  new Promise<boolean>((resolve) => {
    if (Platform.OS === 'web') return resolve(window.confirm(`${title}\n\n${text}`));
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]);
  });

const ORG_TYPE_ICONS: Record<OrgType, string> = {
  bank: 'business-outline',
  government: 'globe-outline',
  company: 'briefcase-outline',
  other: 'grid-outline',
};

/** Choose what kind of organisation this is, and start its names from that template. */
export function TemplateSheet({ visible, onClose, org, onSaved }: { visible: boolean; onClose: () => void; org: OrgFull; onSaved: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const [type, setType] = useState<OrgType>(org.orgType);
  const [modules, setModules] = useState(false);
  const [busy, setBusy] = useState(false);
  const tmpl = ORG_TEMPLATES[type];

  const save = async () => {
    const ok = await confirm(
      'Use this template?',
      'Level and position names go back to the template\'s names. People, units and data stay as they are.',
      'Use template',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/platform/banks/${org.id}/template`, { body: { orgType: type, modules } });
      onSaved();
      toast('Template applied');
      onClose();
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Type of organisation">
      <View style={{ padding: 16, gap: 16 }}>
        {/* Type picker cards */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {ORG_TYPES.map((k) => {
            const selected = k === type;
            return (
              <Pressable
                key={k}
                onPress={() => setType(k)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                style={{
                  flexBasis: '48%',
                  flexGrow: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? t.c.link : t.c.border,
                  backgroundColor: selected ? t.c.primarySoft : t.c.surface,
                }}
              >
                <View style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: selected ? t.c.link : t.c.surfaceAlt,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Icon name={ORG_TYPE_ICONS[k] as any} size={18} color={selected ? '#ffffff' : t.c.muted} />
                </View>
                <Txt v="label" style={{ color: selected ? t.c.link : t.c.text, flex: 1 }} numberOfLines={2}>
                  {ORG_TYPE_LABELS[k]}
                </Txt>
              </Pressable>
            );
          })}
        </View>

        {/* Template preview */}
        <View style={{ borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.border, overflow: 'hidden' }}>
          <View style={{ padding: 12, backgroundColor: t.c.surfaceAlt, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.c.border }}>
            <Txt v="label">Structure levels for this template</Txt>
          </View>
          <View style={{ padding: 12, gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {tmpl.levels.map((lv, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, backgroundColor: t.c.primarySoft, borderWidth: 1, borderColor: t.c.border }}>
                    <Txt v="small" style={{ color: t.c.link, fontWeight: '600' }}>{lv}</Txt>
                  </View>
                  {i < tmpl.levels.length - 1 && <Icon name="chevron-forward" size={14} color={t.c.muted} />}
                </View>
              ))}
            </View>
            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.border, paddingTop: 10, gap: 4 }}>
              <Txt v="small" style={{ fontWeight: '600', color: t.c.muted }}>Positions</Txt>
              <Txt v="small">{BANK_ROLE_KEYS.map((k) => tmpl.roles[k]).join(', ')}</Txt>
            </View>
          </View>
        </View>

        <SwitchRow
          title="Also set the modules for this type"
          subtitle="For example, a government office starts without the loan watchlist"
          value={modules}
          onChange={setModules}
          last
        />
        <Button title="Use this template" onPress={save} loading={busy} />
      </View>
    </Sheet>
  );
}

/** Names of the structure levels, from the top (up to six). */
export function LevelsSheet({ visible, onClose, org, onSaved }: { visible: boolean; onClose: () => void; org: OrgFull; onSaved: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const [levels, setLevels] = useState<string[]>(org.levelLabels.map((l) => l.label));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (visible) setLevels(org.levelLabels.map((l) => l.label));
  }, [visible]);
  const save = async () => {
    setErr(null);
    try {
      await api(`/platform/banks/${org.id}/level-labels`, { method: 'PUT', body: { levels: levels.map((l) => l.trim()) } });
      onSaved();
      toast('Level names saved');
      onClose();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const canSave = levels.every((l) => l.trim().length >= 2);

  return (
    <Sheet visible={visible} onClose={onClose} title="Structure levels">
      <View style={{ padding: 16, gap: 16 }}>
        <Txt v="muted">Name each level from the top of your organisation. Example: Region ' Area ' Branch.</Txt>
        <Banner text={err} />

        {/* Visual hierarchy editor */}
        <View style={{ gap: 0 }}>
          {levels.map((l, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 0 }}>
              {/* Left spine */}
              <View style={{ width: 36, alignItems: 'center' }}>
                <View style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: t.c.primarySoft,
                  borderWidth: 2,
                  borderColor: t.c.link,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 10,
                }}>
                  <Txt v="small" style={{ color: t.c.link, fontWeight: '700' }}>{i + 1}</Txt>
                </View>
                {/* Connector line */}
                {i < levels.length - 1 && (
                  <View style={{ width: 2, flex: 1, backgroundColor: t.c.border, minHeight: 12 }} />
                )}
              </View>
              {/* Input */}
              <View style={{ flex: 1, paddingBottom: i < levels.length - 1 ? 4 : 0 }}>
                <Field
                  label={`Level ${i + 1}`}
                  value={l}
                  onChangeText={(v) => setLevels(levels.map((x, j) => (j === i ? v : x)))}
                  autoCapitalize="words"
                  placeholder={i === 0 ? 'e.g. Region' : i === 1 ? 'e.g. Area' : 'e.g. Branch'}
                />
              </View>
            </View>
          ))}
        </View>

        {/* Live breadcrumb preview */}
        {canSave && (
          <View style={{ padding: 12, borderRadius: 10, backgroundColor: t.c.surfaceAlt, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.border }}>
            <Txt v="small" style={{ fontWeight: '600', color: t.c.muted, marginBottom: 8 }}>Preview</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
              {levels.map((lv, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: t.c.primarySoft, borderWidth: 1, borderColor: t.c.border }}>
                    <Txt v="small" style={{ color: t.c.link, fontWeight: '600' }}>{lv.trim() || `Level ${i + 1}`}</Txt>
                  </View>
                  {i < levels.length - 1 && <Icon name="chevron-forward" size={14} color={t.c.muted} />}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Add / Remove */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Add level"
              variant="secondary"
              small
              icon="add"
              disabled={levels.length >= MAX_LEVELS}
              onPress={() => setLevels([...levels, ''])}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Remove last"
              variant="ghost"
              small
              icon="remove"
              disabled={levels.length <= 1}
              onPress={() => setLevels(levels.slice(0, -1))}
            />
          </View>
        </View>

        <Button title="Save levels" onPress={save} disabled={!canSave} />
      </View>
    </Sheet>
  );
}

/** All positions of an organisation: the standard ones (rename, hide) and its own ones. */
export function PositionsScreen({ route }: any) {
  const id: string = route.params.id;
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['bank', id], queryFn: () => api<{ data: OrgFull }>(`/platform/banks/${id}`).then((r) => r.data) });
  const [names, setNames] = useState<Record<string, string>>({});
  const [hidden, setHidden] = useState<string[]>([]);
  const [editing, setEditing] = useState<Position | 'new' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) {
      setNames(q.data.roleLabels);
      setHidden(q.data.hiddenRoles);
    }
  }, [q.data?.id, q.dataUpdatedAt]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['bank', id] });
  const saveStandard = useMutation({
    mutationFn: () => api(`/platform/banks/${id}/role-labels`, { method: 'PUT', body: { labels: names, hidden } }),
    onSuccess: () => {
      refresh();
      setErr(null);
      toast('Positions saved');
    },
    onError: (e: any) => setErr(e.message),
  });
  if (!q.data) return <Loading />;
  const o = q.data;
  const roleOptions = BANK_ROLE_KEYS.map((k) => ({ value: k, label: o.roleLabels[k] }));
  return (
    <Screen footer={<Button title="Save names" onPress={() => saveStandard.mutate()} loading={saveStandard.isPending} />}>
      <Banner text={err} />
      <Txt v="muted">
        Each standard position has its own access (what people can see and do). Rename them to the organisation's words, and switch off the ones it does not
        use.
      </Txt>
      <Section title="Standard positions">
        <View style={{ padding: 16, gap: 14 }}>
          {BANK_ROLE_KEYS.map((k) => (
            <View key={k} style={{ gap: 6 }}>
              <Field label={ACCESS_HINT[k]} value={names[k] ?? ''} onChangeText={(v) => setNames({ ...names, [k]: v })} autoCapitalize="words" />
              {k !== 'bank_admin' ? (
                <SwitchRow
                  title="Used in this organisation"
                  value={!hidden.includes(k)}
                  onChange={(on) => setHidden(on ? hidden.filter((h) => h !== k) : [...hidden, k])}
                  last
                />
              ) : null}
            </View>
          ))}
        </View>
      </Section>

      <Section title="The organisation's own positions">
        {o.positions.length ? (
          o.positions.map((p, i) => (
            <Row
              key={p.id}
              icon="ribbon-outline"
              title={p.name}
              subtitle={`Access like: ${o.roleLabels[p.baseRole]}`}
              chevron
              onPress={() => setEditing(p)}
              last={i === o.positions.length - 1}
            />
          ))
        ) : (
          <View style={{ padding: 16 }}>
            <Txt v="muted">For example "Deputy Zone Head" or "Customer Operation Manager", with the access of a standard position.</Txt>
          </View>
        )}
      </Section>
      <Button title="Add a position" variant="secondary" icon="add" onPress={() => setEditing('new')} />
      <PositionSheet orgId={id} position={editing} roleOptions={roleOptions} onClose={() => setEditing(null)} onSaved={refresh} />
    </Screen>
  );
}

/** What each standard position can do, shown under its name so the Super Admin picks the right one. */
const ACCESS_HINT: Record<string, string> = {
  bank_admin: 'Admin: structure, users and settings',
  regional_director: 'Top leader: everything in their part of the structure, VIP SMS',
  area_manager: 'Second-level leader: their units, tasks, letters, dashboard',
  area_officer: 'Second-level officer: follows up tasks, visits, findings',
  branch_manager: 'Unit head: their unit, staff, tasks, letters',
  branch_supervisor: 'Supervisor in a unit: tasks, findings, customers',
  branch_officer: 'Officer: own tasks, notes, appointments, letters',
  assistant: 'Assistant: drafts letters and emails for a leader, handles their visitors',
  reception: "Reception: registers visitors at the gate, sees today's visitor appointments",
};

function PositionSheet({
  orgId,
  position,
  roleOptions,
  onClose,
  onSaved,
}: {
  orgId: string;
  position: Position | 'new' | null;
  roleOptions: { value: string; label: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const isNew = position === 'new';
  const [name, setName] = useState('');
  const [base, setBase] = useState('branch_officer');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (position && position !== 'new') {
      setName(position.name);
      setBase(position.baseRole);
    } else if (position === 'new') {
      setName('');
      setBase('branch_officer');
    }
    setErr(null);
  }, [position]);
  const save = async () => {
    try {
      if (isNew) await api(`/platform/banks/${orgId}/positions`, { body: { name: name.trim(), baseRole: base } });
      else {
        const r = await api<{ data: { usersUpdated: number } }>(`/platform/banks/${orgId}/positions/${(position as Position).id}`, {
          method: 'PATCH',
          body: { name: name.trim(), baseRole: base },
        });
        if (r.data.usersUpdated) toast(`Access changed for ${r.data.usersUpdated} people`);
      }
      onSaved();
      toast('Position saved');
      onClose();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const remove = async () => {
    const ok = await confirm('Remove this position?', 'People in it keep their access; their title becomes the standard position name.', 'Remove');
    if (!ok) return;
    try {
      await api(`/platform/banks/${orgId}/positions/${(position as Position).id}`, { method: 'DELETE' });
      onSaved();
      toast('Position removed');
      onClose();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <Sheet visible={!!position} onClose={onClose} title={isNew ? 'Add a position' : 'Position'}>
      <View style={{ padding: 16, gap: 12 }}>
        <Banner text={err} />
        <Field label="Position name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="For example: Deputy Zone Head" />
        <Select label="Access like" value={base} onChange={setBase} options={roleOptions} />
        <Txt v="small">People in this position can see and do what the chosen standard position can.</Txt>
        <Button title="Save" onPress={save} disabled={name.trim().length < 2} />
        {!isNew ? <Button title="Remove position" variant="ghost" onPress={remove} /> : null}
      </View>
    </Sheet>
  );
}

interface OrgUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  roleKey: string;
  positionId: string | null;
  roleLabel: string;
  unitName: string | null;
  status: 'active' | 'disabled';
}

/** The people of one organisation, for the Super Admin. */
export function OrgUsersScreen({ route }: any) {
  const id: string = route.params.id;
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<OrgUser | null>(null);
  const org = useQuery({ queryKey: ['bank', id], queryFn: () => api<{ data: OrgFull }>(`/platform/banks/${id}`).then((r) => r.data) });
  const q = useQuery({
    queryKey: ['org-users', id, search],
    queryFn: () =>
      api<{ items: OrgUser[]; total: number }>(`/platform/banks/${id}/users?limit=100${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ''}`),
  });
  return (
    <Screen>
      <Field label="Search" value={search} onChangeText={setSearch} placeholder="Name or email" autoCapitalize="none" />
      {q.data && !q.data.items.length ? (
        <EmptyState icon="people-outline" title="Nobody yet" body="The organisation's admin adds people, or imports them from Excel." />
      ) : null}
      <Section title={q.data ? `${q.data.total} people` : 'People'}>
        {(q.data?.items ?? []).map((u, i, arr) => (
          <Row
            key={u.id}
            icon={u.status === 'active' ? 'person-outline' : 'person-remove-outline'}
            title={u.fullName}
            subtitle={[u.roleLabel, u.unitName, u.status === 'disabled' ? 'Disabled' : null].filter(Boolean).join(' · ')}
            chevron
            onPress={() => setOpen(u)}
            last={i === arr.length - 1}
          />
        ))}
      </Section>
      {org.data ? <OrgUserSheet org={org.data} user={open} onClose={() => setOpen(null)} /> : null}
    </Screen>
  );
}

function OrgUserSheet({ org, user, onClose }: { org: OrgFull; user: OrgUser | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [position, setPosition] = useState('');
  const [temp, setTemp] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone ?? '');
      setPosition(user.positionId ? `p:${user.positionId}` : `r:${user.roleKey}`);
      setTemp(null);
      setErr(null);
    }
  }, [user?.id]);
  if (!user) return null;
  const options = [
    ...BANK_ROLE_KEYS.filter((k) => !org.hiddenRoles.includes(k) || k === user.roleKey).map((k) => ({ value: `r:${k}`, label: org.roleLabels[k] })),
    ...org.positions.map((p) => ({ value: `p:${p.id}`, label: `${p.name} (access like ${org.roleLabels[p.baseRole]})` })),
  ];
  const refresh = () => qc.invalidateQueries({ queryKey: ['org-users', org.id] });
  const save = async (extra: Record<string, unknown> = {}) => {
    setErr(null);
    try {
      const pos = position.startsWith('p:') ? { positionId: position.slice(2) } : { roleKey: position.slice(2), positionId: null };
      await api(`/platform/banks/${org.id}/users/${user.id}`, { method: 'PATCH', body: { fullName: fullName.trim(), phone: phone.trim(), ...pos, ...extra } });
      refresh();
      toast('Saved');
      if (!Object.keys(extra).length) onClose();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const reset = async () => {
    const ok = await confirm('Reset password?', `${user.fullName} gets a new temporary password and is signed out on every device.`, 'Reset');
    if (!ok) return;
    try {
      setTemp(
        (await api<{ data: { temporaryPassword: string } }>(`/platform/banks/${org.id}/users/${user.id}/reset-password`, { body: {} })).data.temporaryPassword,
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <Sheet visible={!!user} onClose={onClose} title={user.fullName}>
      <View style={{ padding: 16, gap: 12 }}>
        <Banner text={err} />
        <Txt v="small">{user.email}</Txt>
        <Field label="Full name" value={fullName} onChangeText={setFullName} autoCapitalize="words" />
        <Select label="Position" value={position} onChange={setPosition} options={options} />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Button title="Save" onPress={() => save()} />
        {temp ? (
          <Card style={{ gap: 8 }}>
            <Txt v="label">Temporary password</Txt>
            <Txt selectable style={{ fontSize: 20, fontWeight: '700' }}>
              {temp}
            </Txt>
            <Txt v="small">Shown once. Give it to the person privately; they choose their own at the next sign-in.</Txt>
            <Button
              title="Copy"
              small
              variant="secondary"
              onPress={async () => {
                await Clipboard.setStringAsync(temp);
                toast('Copied');
              }}
            />
          </Card>
        ) : (
          <Button title="Reset password" variant="secondary" icon="key-outline" onPress={reset} />
        )}
        <Button
          title={user.status === 'active' ? 'Disable account' : 'Enable account'}
          variant="ghost"
          onPress={async () => {
            await save({ status: user.status === 'active' ? 'disabled' : 'active' });
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}
