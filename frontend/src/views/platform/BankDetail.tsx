import React, { useState } from 'react';
import { Image, Platform, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_LABELS, MODULE_KEYS, ORG_TYPE_LABELS, type ModuleKey, type OrgType } from '@blp/shared';
import { LevelsSheet, TemplateSheet, type Position } from './OrgStructure';
import { api, assetUrl } from '../../models/api';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Card, Field, Loading, Row, Screen, Section, Sheet, SwitchRow, Txt, useToast } from '../../components/index';

interface BankFull {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  status: 'active' | 'suspended';
  logoUrl: string | null;
  modules: Record<ModuleKey, boolean>;
  moduleTexts?: Partial<Record<ModuleKey, { label: string | null; description: string | null }>>;
  roleLabels: Record<string, string>;
  orgType: OrgType;
  hiddenRoles: string[];
  levelLabels: { level: number; label: string }[];
  positions: Position[];
  admins: { id: string; fullName: string; email: string; status: string }[];
  userCount: number;
  uploadModules: string[];
}

const UPLOAD_MODULE_OPTIONS: { key: string; label: string }[] = [
  { key: 'dashboard', label: 'Branch performance (weekly file)' },
];

export function BankDetail({ route, navigation }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const id: string = route.params.id;
  const q = useQuery({ queryKey: ['bank', id], queryFn: () => api<{ data: BankFull }>(`/platform/banks/${id}`).then((r) => r.data) });
  const [templateOpen, setTemplateOpen] = useState(false);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [brandOpen, setBrandOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['bank', id] });
    qc.invalidateQueries({ queryKey: ['banks'] });
  };
  const patch = useMutation({
    mutationFn: (body: any) => api(`/platform/banks/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      refresh();
      toast('Saved');
    },
    onError: (e: any) => toast(e.message),
  });
  const setModule = useMutation({
    mutationFn: (m: Partial<Record<ModuleKey, boolean>>) => api(`/platform/banks/${id}/modules`, { method: 'PUT', body: { modules: m } }),
    onSuccess: refresh,
    onError: (e: any) => toast(e.message),
  });

  const uploadLogo = async () => {
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (pick.canceled || !pick.assets[0]) return;
    const asset = pick.assets[0];
    const form = new FormData();
    if (Platform.OS === 'web') {
      const blob = await (await fetch(asset.uri)).blob();
      form.append('file', blob, asset.fileName ?? 'logo.png');
    } else {
      form.append('file', { uri: asset.uri, name: asset.fileName ?? 'logo.png', type: asset.mimeType ?? 'image/png' } as any);
    }
    try {
      const up = await api<{ data: { id: string } }>(`/files?bankId=${id}`, { form });
      patch.mutate({ logoFileId: up.data.id });
    } catch (e: any) {
      toast(e.message);
    }
  };

  if (q.isLoading || !q.data) return <Loading />;
  const b = q.data;
  return (
    <Screen>
      <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 20 }}>
        {b.logoUrl ? (
          <Image source={{ uri: assetUrl(b.logoUrl)! }} style={{ width: 120, height: 60 }} resizeMode="contain" accessibilityLabel={`${b.name} logo`} />
        ) : (
          <View style={{ width: 56, height: 56, borderRadius: 14, backgroundColor: b.primaryColor }} />
        )}
        <Txt v="h2" center>
          {b.name}
        </Txt>
        <Txt v="muted">
          {ORG_TYPE_LABELS[b.orgType]} · {b.shortName} · {b.userCount} {Number(b.userCount) === 1 ? 'user' : 'users'}
        </Txt>
      </Card>

      <Section title="Brand">
        <Row icon="image-outline" title={b.logoUrl ? 'Change logo' : 'Upload logo'} chevron onPress={uploadLogo} />
        <Row
          icon="color-palette-outline"
          title="Name and colors"
          subtitle={`${b.primaryColor} · ${b.accentColor}`}
          chevron
          last
          onPress={() => setBrandOpen(true)}
        />
      </Section>

      <Section title="Structure and positions">
        <Row icon="business-outline" title="Type of organisation" subtitle={ORG_TYPE_LABELS[b.orgType]} chevron onPress={() => setTemplateOpen(true)} />
        <Row
          icon="git-network-outline"
          title="Structure levels"
          subtitle={b.levelLabels.map((l) => l.label).join(' › ')}
          chevron
          onPress={() => setLevelsOpen(true)}
        />
        <Row
          icon="ribbon-outline"
          title="Positions"
          subtitle={`${Object.keys(b.roleLabels).length - b.hiddenRoles.length} standard in use${b.positions.length ? ` · ${b.positions.length} own` : ''}`}
          chevron
          onPress={() => navigation.navigate('OrgPositions', { id })}
        />
        <Row
          icon="people-outline"
          title="People"
          subtitle={`${b.userCount} ${Number(b.userCount) === 1 ? 'user' : 'users'}`}
          chevron
          onPress={() => navigation.navigate('OrgUsers', { id })}
        />
        <Row
          icon="enter-outline"
          title="Visitors and reception"
          subtitle="Who registers, who books, SMS, case types"
          chevron
          onPress={() => navigation.navigate('VisitorSettings', { bankId: id })}
        />
        <Row
          icon="book-outline"
          title="User guide"
          subtitle="Pages, pictures and who sees them"
          chevron
          onPress={() => navigation.navigate('GuideSetup', { bankId: id })}
        />
        <Row
          icon="bulb-outline"
          title="Knowledge base"
          subtitle="Topics, who writes, review before publishing"
          chevron
          onPress={() => navigation.navigate('KnowledgeSetup', { bankId: id })}
        />
        <Row
          icon="chatbubbles-outline"
          title="Complaints and incidents"
          subtitle="Categories, days to resolve, escalation, SMS to customers"
          chevron
          onPress={() => navigation.navigate('ComplaintSetup', { bankId: id })}
        />
        <Row
          icon="library-outline"
          title="Document library"
          subtitle="Kinds of document, sign-off, who publishes"
          chevron
          onPress={() => navigation.navigate('DocumentSetup', { bankId: id })}
        />
        <Row
          icon="cube-outline"
          title="Assets"
          subtitle="Who manages the register, repair approval, categories and service intervals"
          chevron
          onPress={() => navigation.navigate('AssetSetup', { bankId: id })}
        />
        <Row
          icon="wallet-outline"
          title="Budget and expenses"
          subtitle="Expense approval, who sets budgets, budget year, categories"
          chevron
          onPress={() => navigation.navigate('BudgetSetup', { bankId: id })}
        />
        <Row
          icon="checkmark-done-outline"
          title="Approval types"
          subtitle="Kinds of request this organisation uses and who approves each"
          chevron
          onPress={() => navigation.navigate('ApprovalSetup', { bankId: id })}
        />
        <Row
          icon="speedometer-outline"
          title="KPIs and evaluation"
          subtitle="This organisation’s KPIs, the KPIs of each position, the evaluation period"
          chevron
          onPress={() => navigation.navigate('PerformanceSetup', { bankId: id })}
        />
        <Row
          icon="people-circle-outline"
          title="Leave and attendance"
          subtitle="How attendance is recorded, who approves leave, who sees profiles"
          chevron
          onPress={() => navigation.navigate('PeopleSettings', { bankId: id })}
        />
        <Row
          icon="sparkles-outline"
          title="AI services and rules"
          subtitle="Paste keys for the AI services this organisation asked for; what the AI may read"
          chevron
          last
          onPress={() => navigation.navigate('AiSetup', { bankId: id })}
        />
      </Section>

      <Section title="Modules">
        <Row
          icon="text-outline"
          title="Names and descriptions of modules"
          subtitle="What this organisation calls each module, and the line under it"
          chevron
          onPress={() => navigation.navigate('ModuleTexts', { bankId: id })}
        />
        {MODULE_KEYS.map((k, i) => (
          <SwitchRow
            key={k}
            title={b.moduleTexts?.[k]?.label ?? MODULE_LABELS[k]}
            value={!!b.modules[k]}
            onChange={(v) => setModule.mutate({ [k]: v })}
            last={i === MODULE_KEYS.length - 1}
          />
        ))}
      </Section>

      <Section title={`${b.roleLabels.bank_admin ?? 'Admin'}s`}>
        {b.admins.map((a, i) => (
          <Row key={a.id} icon="shield-checkmark-outline" title={a.fullName} subtitle={a.email} last={i === b.admins.length - 1} />
        ))}
      </Section>

      <Section title="Data Uploader">
        {UPLOAD_MODULE_OPTIONS.map((opt, i) => (
          <SwitchRow
            key={opt.key}
            title={opt.label}
            value={(b.uploadModules ?? ['dashboard']).includes(opt.key)}
            onChange={(on) => {
              const current = b.uploadModules ?? ['dashboard'];
              const next = on ? [...current, opt.key] : current.filter((m) => m !== opt.key);
              patch.mutate({ uploadModules: next });
            }}
            last={i === UPLOAD_MODULE_OPTIONS.length - 1}
          />
        ))}
      </Section>

      <Section title="Status">
        <SwitchRow
          title="Organisation is active"
          subtitle="Suspending signs out every user of this organisation"
          value={b.status === 'active'}
          onChange={(on) => patch.mutate({ status: on ? 'active' : 'suspended' })}
          last
        />
      </Section>

      <TemplateSheet visible={templateOpen} onClose={() => setTemplateOpen(false)} org={b} onSaved={refresh} />
      <LevelsSheet visible={levelsOpen} onClose={() => setLevelsOpen(false)} org={b} onSaved={refresh} />
      <BrandSheet visible={brandOpen} onClose={() => setBrandOpen(false)} bank={b} onSave={(body) => patch.mutateAsync(body).then(() => setBrandOpen(false))} />
    </Screen>
  );
}

function BrandSheet({ visible, onClose, bank, onSave }: { visible: boolean; onClose: () => void; bank: BankFull; onSave: (b: any) => Promise<any> }) {
  const [name, setName] = useState(bank.name);
  const [primary, setPrimary] = useState(bank.primaryColor);
  const [accent, setAccent] = useState(bank.accentColor);
  const bad = (v: string) => !/^#[0-9A-Fa-f]{6}$/.test(v.trim());
  return (
    <Sheet visible={visible} onClose={onClose} title="Name and colors">
      <View style={{ padding: 16, gap: 12 }}>
        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field
          label="Main color"
          value={primary}
          onChangeText={setPrimary}
          autoCapitalize="none"
          error={bad(primary) ? 'Use a color like #0B2F5B' : undefined}
        />
        <Field
          label="Accent color"
          value={accent}
          onChangeText={setAccent}
          autoCapitalize="none"
          error={bad(accent) ? 'Use a color like #F7941D' : undefined}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, height: 40, borderRadius: 10, backgroundColor: bad(primary) ? '#ccc' : primary }} />
          <View style={{ flex: 1, height: 40, borderRadius: 10, backgroundColor: bad(accent) ? '#ccc' : accent }} />
        </View>
        <Button
          title="Save"
          disabled={bad(primary) || bad(accent)}
          onPress={() => onSave({ name: name.trim(), primaryColor: primary.trim(), accentColor: accent.trim() })}
        />
      </View>
    </Sheet>
  );
}
