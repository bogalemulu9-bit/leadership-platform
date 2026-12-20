import { MODULE_KEYS, MODULE_LABELS } from '@blp/shared';
import React, { useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { Badge, Banner, Button, Chips, Field, IconButton, Row, Screen, Section, Select, Sheet, SwitchRow, Txt, useToast } from '../../components/index';
import { Shot } from './GuideScreens';

interface Page {
  id?: string;
  stdKey?: string | null;
  moduleKey: string | null;
  title: string;
  description: string | null;
  steps: string[];
  image: string | null;
  imageUrl: string | null;
  roleKeys: string[];
  active: boolean;
}

/**
 * The user guide of one organisation: add, change, delete and reorder pages, replace pictures, choose which
 * positions see each page, or go back to the standard guide. The Super Admin opens it from the organisation;
 * the organisation admin from Settings.
 */
export function GuideSetup({ route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/guide` : '/guide/setup';
  const q = useQuery({
    queryKey: ['guide-setup', bankId ?? 'mine'],
    queryFn: () => api<{ data: { pages: Page[]; standardCount: number } }>(base).then((r) => r.data),
  });
  const roles = useQuery({
    queryKey: ['guide-setup', 'roles', bankId ?? 'mine'],
    queryFn: () =>
      api<{ data: { roles: { key: string; label: string }[] } }>(bankId ? `/platform/banks/${bankId}/approvals` : '/approvals/setup')
        .then((r) => r.data.roles)
        .catch(() => [] as { key: string; label: string }[]),
  });
  const [edit, setEdit] = useState<Page | null>(null);
  const [stepsText, setStepsText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = q.data?.pages ?? [];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['guide-setup'] });
    qc.invalidateQueries({ queryKey: ['guide'] });
  };
  const run = async (fn: () => Promise<any>, msg: string, after?: () => void) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      refresh();
      toast(translate(msg));
      after?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const open = (p: Page) => {
    setError(null);
    setEdit({ ...p });
    setStepsText(p.steps.join('\n'));
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = pages.map((p) => p.id!);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api(`${base}/order`, { method: 'PUT', body: { ids } }), 'Saved');
  };
  const pickImage = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0] || !edit) return;
    const a = r.assets[0];
    const form = new FormData();
    if (a.file) form.append('file', a.file, a.name);
    else form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'image/jpeg' } as any);
    try {
      const res = await api<{ data: { image: string; imageUrl: string } }>(`${base}/image`, { form });
      setEdit({ ...edit, image: res.data.image, imageUrl: res.data.imageUrl });
    } catch (e: any) {
      setError(e.message);
    }
  };
  const save = () => {
    if (!edit) return;
    const body = {
      moduleKey: edit.moduleKey,
      title: edit.title.trim(),
      description: edit.description?.trim() || null,
      steps: stepsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      image: edit.image,
      roleKeys: edit.roleKeys,
      active: edit.active,
    };
    return run(
      () => (edit.id ? api(`${base}/pages/${edit.id}`, { method: 'PATCH', body }) : api(`${base}/pages`, { body })),
      'Saved',
      () => setEdit(null),
    );
  };
  const name = (k: string | null) => (k ? translate(MODULE_LABELS[k as keyof typeof MODULE_LABELS] ?? k) : translate('Getting started'));
  return (
    <Screen
      footer={
        <Button
          title="Add a page"
          icon="add"
          onPress={() => open({ moduleKey: null, title: '', description: null, steps: [], image: null, imageUrl: null, roleKeys: [], active: true })}
        />
      }
    >
      <Banner text={error} />
      <Txt v="small">
        People see the pages of the modules this organisation uses, for their position. Change the words, replace a picture with your own screen, hide pages or
        add new ones.
      </Txt>
      <Section title={tx('Pages ({0})', String(pages.length))}>
        {pages.map((p, i) => (
          <Row
            key={p.id}
            icon={p.imageUrl ? 'image-outline' : 'document-text-outline'}
            title={p.title}
            subtitle={[name(p.moduleKey), p.roleKeys.length ? tx('{0} positions', String(p.roleKeys.length)) : translate('everyone')].join(' · ')}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {!p.active ? <Badge text={translate('Hidden')} /> : null}
                <IconButton name="arrow-up" label="Move up" onPress={() => move(i, -1)} />
                <IconButton name="arrow-down" label="Move down" onPress={() => move(i, 1)} />
              </View>
            }
            last={i === pages.length - 1}
            onPress={() => open(p)}
          />
        ))}
      </Section>
      <Section title="Standard guide">
        <Row
          icon="add-circle-outline"
          title="Add standard pages that are missing"
          subtitle={tx('The standard guide has {0} pages', String(q.data?.standardCount ?? 0))}
          chevron
          onPress={() => run(() => api(`${base}/add-missing`, { method: 'POST' }), 'Saved')}
        />
        <Row
          icon="refresh-outline"
          title="Start again from the standard guide"
          subtitle="Your changes and added pages are removed"
          chevron
          last
          onPress={() => run(() => api(`${base}/reset`, { method: 'POST' }), 'Saved')}
        />
      </Section>

      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.id ? translate('Change the page') : translate('Add a page')}>
        {edit ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Banner text={error} />
            <Select
              label="Module"
              value={edit.moduleKey ?? ''}
              options={[{ value: '', label: translate('Getting started') }, ...MODULE_KEYS.map((k) => ({ value: k, label: translate(MODULE_LABELS[k]) }))]}
              onChange={(v) => setEdit({ ...edit, moduleKey: v || null })}
            />
            <Field label="Title" value={edit.title} onChangeText={(v) => setEdit({ ...edit, title: v })} />
            <Field label="What it is for" value={edit.description ?? ''} onChangeText={(v) => setEdit({ ...edit, description: v })} optional multiline />
            <Field label="Steps, one per line" value={stepsText} onChangeText={setStepsText} optional multiline />
            {edit.imageUrl ? <Shot uri={edit.imageUrl} height={300} /> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={edit.imageUrl ? 'Replace the picture' : 'Add a picture'}
                  small
                  variant="secondary"
                  icon="image-outline"
                  onPress={() => void pickImage()}
                />
              </View>
              {edit.imageUrl ? (
                <View style={{ flex: 1 }}>
                  <Button title="Remove the picture" small variant="ghost" onPress={() => setEdit({ ...edit, image: null, imageUrl: null })} />
                </View>
              ) : null}
            </View>
            <Txt v="label">Who sees it</Txt>
            <Chips
              options={(roles.data ?? []).map((r) => ({ value: r.key, label: r.label }))}
              value=""
              selected={edit.roleKeys}
              onChange={(v) => setEdit({ ...edit, roleKeys: edit.roleKeys.includes(v) ? edit.roleKeys.filter((x) => x !== v) : [...edit.roleKeys, v] })}
            />
            <Txt v="small">{edit.roleKeys.length ? translate('Only the positions chosen.') : translate('Everyone (choose positions to limit it).')}</Txt>
            <SwitchRow title="Shown" value={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} last />
            <Button title="Save" onPress={save} loading={busy} disabled={edit.title.trim().length < 2} />
            {edit.id ? (
              <Button
                title="Delete this page"
                variant="danger"
                onPress={() =>
                  run(
                    () => api(`${base}/pages/${edit.id}`, { method: 'DELETE' }),
                    'Deleted',
                    () => setEdit(null),
                  )
                }
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
