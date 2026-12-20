import React, { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { OrgUnit } from '../../models/types';
import { useTheme } from '../../theme/theme';
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  Field,
  Icon,
  MoreDetails,
  Row,
  Screen,
  Section,
  Select,
  Sheet,
  Txt,
  formErrors,
  useToast,
} from '../../components/index';
import { treeOrder, unitOptions, useAdminMeta, useUnits } from './hooks';

type Editing = { mode: 'add'; parent: OrgUnit | null } | { mode: 'edit'; unit: OrgUnit };

export function StructureScreen() {
  const t = useTheme();
  const meta = useAdminMeta();
  const units = useUnits();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Editing | null>(null);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const levelLabel = (lvl: number) => meta.data?.levelLabels.find((l) => l.level === lvl)?.label ?? `Level ${lvl}`;

  const ordered = treeOrder(units.data ?? []);
  const hasKids = new Set((units.data ?? []).map((u) => u.parentId));
  // A unit is shown when every ancestor is expanded. Top level is always shown.
  const byId = new Map((units.data ?? []).map((u) => [u.id, u]));
  const visible = ordered.filter((u) => {
    let p = u.parentId;
    while (p) {
      if (!open[p]) return false;
      p = byId.get(p)?.parentId ?? null;
    }
    return true;
  });

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={units.isRefetching} onRefresh={() => void units.refetch()} />}
      footer={<Button title={`Add ${levelLabel(1).toLowerCase()}`} icon="add" onPress={() => setEditing({ mode: 'add', parent: null })} />}
    >
      <Row
        icon="layers-outline"
        title="Level names"
        subtitle={(meta.data?.levelLabels ?? []).map((l) => l.label).join(' › ')}
        chevron
        onPress={() => setLevelsOpen(true)}
      />
      {visible.length ? (
        <Section title={`${units.data?.length ?? 0} units`}>
          {visible.map((u, i) => (
            <Pressable
              key={u.id}
              onPress={() => setEditing({ mode: 'edit', unit: u })}
              style={({ pressed }) => ({
                minHeight: 56,
                flexDirection: 'row',
                alignItems: 'center',
                paddingLeft: 8 + u.depth * 20,
                paddingRight: 12,
                gap: 6,
                backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
                borderBottomWidth: i === visible.length - 1 ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: t.c.border,
              })}
            >
              <Pressable
                onPress={() => setOpen({ ...open, [u.id]: !open[u.id] })}
                disabled={!hasKids.has(u.id)}
                accessibilityLabel={open[u.id] ? 'Collapse' : 'Expand'}
                style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                {hasKids.has(u.id) ? <Icon name={open[u.id] ? 'chevron-down' : 'chevron-forward'} size={18} color={t.c.muted} /> : null}
              </Pressable>
              <View style={{ flex: 1, paddingVertical: 8 }}>
                <Txt color={u.isActive ? t.c.text : t.c.muted}>{u.name}</Txt>
                <Txt v="small">
                  {levelLabel(u.level)}
                  {u.code ? ` · ${u.code}` : ''}
                  {u.userCount ? ` · ${u.userCount} ${Number(u.userCount) === 1 ? 'person' : 'people'}` : ''}
                </Txt>
              </View>
              {!u.isActive ? <Badge text="Inactive" /> : null}
            </Pressable>
          ))}
        </Section>
      ) : units.isLoading ? null : (
        <EmptyState
          icon="git-network-outline"
          title="No structure yet"
          body={`Start with a ${levelLabel(1).toLowerCase()}, then add ${levelLabel(2).toLowerCase()}s and ${levelLabel(3).toLowerCase()}es under it.`}
        />
      )}
      <UnitSheet editing={editing} onClose={() => setEditing(null)} levelLabel={levelLabel} onAddChild={(parent) => setEditing({ mode: 'add', parent })} />
      <LevelsSheet visible={levelsOpen} onClose={() => setLevelsOpen(false)} labels={meta.data?.levelLabels ?? []} />
    </Screen>
  );
}

function UnitSheet({
  editing,
  onClose,
  levelLabel,
  onAddChild,
}: {
  editing: Editing | null;
  onClose: () => void;
  levelLabel: (l: number) => string;
  onAddChild: (u: OrgUnit) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useAdminMeta();
  const units = useUnits();
  const unit = editing?.mode === 'edit' ? editing.unit : null;
  const parent = editing?.mode === 'add' ? editing.parent : null;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ banner: string; fields: Record<string, string> } | null>(null);
  const key = editing ? (editing.mode === 'edit' ? editing.unit.id : `add-${editing.parent?.id ?? 'top'}`) : 'none';
  const [lastKey, setLastKey] = useState('');
  if (key !== lastKey) {
    setLastKey(key);
    setName(unit?.name ?? '');
    setCode(unit?.code ?? '');
    setParentId(unit?.parentId ?? null);
    setErr(null);
  }

  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ['units'] });
    toast(msg);
    onClose();
  };

  const save = async () => {
    if (name.trim().length < 2) return setErr({ banner: '', fields: { name: 'Enter a name' } });
    setBusy(true);
    try {
      if (unit) {
        await api(`/admin/org-units/${unit.id}`, {
          method: 'PATCH',
          body: { name: name.trim(), code: code.trim() || null, ...(parentId !== unit.parentId ? { parentId } : {}) },
        });
        done('Saved');
      } else {
        await api('/admin/org-units', { body: { name: name.trim(), parentId: parent?.id ?? null, code: code.trim() || null } });
        done('Added');
      }
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!unit) return;
    setBusy(true);
    try {
      await api(`/admin/org-units/${unit.id}`, { method: 'PATCH', body: { isActive: !unit.isActive } });
      done(unit.isActive ? 'Deactivated' : 'Activated');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const level = unit ? unit.level : (parent?.level ?? 0) + 1;
  const title = unit ? unit.name : `New ${levelLabel(level).toLowerCase()}${parent ? ` in ${parent.name}` : ''}`;
  return (
    <Sheet visible={!!editing} onClose={onClose} title={title}>
      <View style={{ padding: 16, gap: 14 }}>
        <Banner text={err?.banner} />
        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" error={err?.fields.name} />
        <MoreDetails label={unit ? 'Code and position' : 'Code'}>
          <Field
            label="Code"
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            optional
            hint="Used to match rows in uploaded Excel files"
            error={err?.fields.code}
          />
          {unit ? (
            <Select
              label="Belongs to"
              optional
              value={parentId ?? '__top'}
              onChange={(v) => setParentId(v === '__top' ? null : v)}
              options={[{ value: '__top', label: 'Top level' }, ...unitOptions(units.data, meta.data?.levelLabels, unit.id)]}
              error={err?.fields.parentId}
            />
          ) : null}
        </MoreDetails>
        <Button title={unit ? 'Save' : 'Add'} onPress={save} loading={busy} />
        {unit && unit.isActive && unit.level < 6 ? (
          <Button title={`Add ${levelLabel(unit.level + 1).toLowerCase()} under it`} variant="secondary" icon="add" onPress={() => onAddChild(unit)} />
        ) : null}
        {unit ? <Button title={unit.isActive ? 'Deactivate' : 'Activate'} variant="ghost" onPress={toggleActive} /> : null}
      </View>
    </Sheet>
  );
}

function LevelsSheet({ visible, onClose, labels }: { visible: boolean; onClose: () => void; labels: { level: number; label: string }[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [values, setValues] = useState<string[]>([]);
  const [seen, setSeen] = useState(false);
  if (visible && !seen) {
    setSeen(true);
    setValues([1, 2, 3, 4].map((l) => labels.find((x) => x.level === l)?.label ?? ''));
  }
  if (!visible && seen) setSeen(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const out = values.map((label, i) => ({ level: i + 1, label: label.trim() })).filter((l) => l.label);
    try {
      await api('/admin/level-labels', { method: 'PUT', body: { labels: out } });
      qc.invalidateQueries({ queryKey: ['admin-meta'] });
      toast('Saved');
      onClose();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Level names">
      <View style={{ padding: 16, gap: 12 }}>
        <Txt v="muted">What your bank calls each level, from the top. Leave a level empty if you don't use it.</Txt>
        <Banner text={err} />
        {values.map((v, i) => (
          <Field
            key={i}
            label={`Level ${i + 1}`}
            value={v}
            optional={i > 0}
            onChangeText={(x) => setValues(values.map((y, j) => (j === i ? x : y)))}
            autoCapitalize="words"
          />
        ))}
        <Button title="Save" onPress={save} />
      </View>
    </Sheet>
  );
}
