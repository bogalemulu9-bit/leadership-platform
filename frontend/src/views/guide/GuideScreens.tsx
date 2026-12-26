import { MODULE_LABELS, type ModuleKey } from '@blp/shared';
import React, { useMemo, useState } from 'react';
import { Image, RefreshControl, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Card, EmptyState, Field, Row, Screen, Section, Txt } from '../../components/index';

export interface GuidePage {
  id: string;
  moduleKey: string | null;
  title: string;
  description: string | null;
  steps: string[];
  imageUrl: string | null;
}

/** The module's name as this organisation calls it. */
export function useModuleName() {
  const { me } = useAuth();
  return (key: string | null) =>
    key ? (me?.moduleTexts?.[key as ModuleKey]?.label ?? translate(MODULE_LABELS[key as ModuleKey] ?? key)) : translate('Getting started');
}

/** A phone-shaped screenshot. */
export function Shot({ uri, title }: { uri: string; height?: number; title?: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  // Fit inside the available screen width with phone aspect ratio (9:19.5).
  // Clamp: at most 300px wide, at least 180px wide.
  const imgW = Math.min(Math.max(width * 0.72, 180), 300);
  const imgH = Math.round(imgW * (844 / 390));
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ borderRadius: 18, borderWidth: 6, borderColor: '#1f2937', overflow: 'hidden', backgroundColor: t.c.bg }}>
        <Image
          source={{ uri }}
          style={{ width: imgW, height: imgH }}
          resizeMode="cover"
          accessibilityLabel={title ? tx('Screenshot of {0}', title) : translate('Screenshot')}
        />
      </View>
    </View>
  );
}

/** Every page of the guide this person sees, grouped by module, with a search. */
export function GuideScreen({ navigation }: any) {
  const name = useModuleName();
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['guide'], queryFn: () => api<{ items: GuidePage[] }>('/guide').then((r) => r.items) });
  const pages = q.data ?? [];
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (s.length < 2) return pages;
    return pages.filter((p) => [p.title, p.description ?? '', ...p.steps, name(p.moduleKey)].join(' ').toLowerCase().includes(s));
  }, [pages, search]);
  const groups = useMemo(() => {
    const m = new Map<string, GuidePage[]>();
    for (const p of shown) m.set(p.moduleKey ?? '', [...(m.get(p.moduleKey ?? '') ?? []), p]);
    return [...m.entries()];
  }, [shown]);
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Card style={{ gap: 4 }}>
        <Txt v="h3">How the system works</Txt>
        <Txt v="small">Each page shows a screen and the steps. Start with "Getting started", then open the parts you use.</Txt>
      </Card>
      <Field label="" value={search} onChangeText={setSearch} placeholder="Search the guide, for example leave" />
      {groups.map(([key, list]) => (
        <Section key={key || 'start'} title={name(key || null)}>
          {list.map((p, i) => (
            <Row
              key={p.id}
              icon={p.imageUrl ? 'image-outline' : 'document-text-outline'}
              title={p.title}
              subtitle={p.description ?? undefined}
              chevron
              last={i === list.length - 1}
              onPress={() => navigation.navigate('GuidePage', { id: p.id })}
            />
          ))}
        </Section>
      ))}
      {!shown.length && !q.isLoading ? (
        <EmptyState icon="book-outline" title={search.trim() ? 'Nothing found' : 'No guide pages yet'} body="Ask your administrator to set up the guide." />
      ) : null}
    </Screen>
  );
}

/** One page: the screenshot, what it is for, and the steps. Previous and next follow the guide's order. */
export function GuidePageScreen({ route, navigation }: any) {
  const id: string = route.params.id;
  const name = useModuleName();
  const q = useQuery({ queryKey: ['guide'], queryFn: () => api<{ items: GuidePage[] }>('/guide').then((r) => r.items) });
  const pages = q.data ?? [];
  const i = pages.findIndex((p) => p.id === id);
  const p = pages[i];
  if (!p) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const prev = pages[i - 1];
  const next = pages[i + 1];
  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Previous"
              variant="secondary"
              icon="chevron-back"
              disabled={!prev}
              onPress={() => navigation.replace('GuidePage', { id: prev!.id })}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Next" icon="chevron-forward" disabled={!next} onPress={() => navigation.replace('GuidePage', { id: next!.id })} />
          </View>
        </View>
      }
    >
      <Txt v="small">{tx('{0} · page {1} of {2}', name(p.moduleKey), String(i + 1), String(pages.length))}</Txt>
      <Txt v="title">{p.title}</Txt>
      {p.description ? <Txt>{p.description}</Txt> : null}
      {p.imageUrl ? <Shot uri={p.imageUrl} title={p.title} /> : null}
      {p.steps.length ? (
        <Card style={{ gap: 10 }}>
          <Txt v="label">Steps</Txt>
          {p.steps.map((s, k) => (
            <View key={k} style={{ flexDirection: 'row', gap: 10 }}>
              <Txt v="h3" style={{ width: 22 }}>{`${k + 1}.`}</Txt>
              <Txt style={{ flex: 1 }}>{s}</Txt>
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
