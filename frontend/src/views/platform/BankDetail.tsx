import React, { useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_LABELS, MODULE_KEYS, ORG_TYPE_LABELS, type ModuleKey, type OrgType } from '@blp/shared';
import { LevelsSheet, TemplateSheet, type Position } from './OrgStructure';
import { api, assetUrl } from '../../models/api';
import { useTheme } from '../../theme/theme';
import { useResponsive } from '../../theme/responsive';
import { Banner, Button, Card, Field, Icon, Loading, Row, Screen, Section, Sheet, SwitchRow, Txt, useToast } from '../../components/index';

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
  const { isTablet } = useResponsive();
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
    onSuccess: () => { refresh(); toast('Saved'); },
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
  const levels = b.levelLabels.map((l) => l.label);

  return (
    <Screen>
      {/* ── Hero card ── */}
      <Card style={{ overflow: 'hidden', padding: 0 }}>
        {/* Colored top band */}
        <View style={{ height: 8, backgroundColor: b.primaryColor }} />
        <View style={{ padding: 20, alignItems: 'center', gap: 12 }}>
          {b.logoUrl ? (
            <View style={{ width: isTablet ? 160 : 120, height: isTablet ? 80 : 60, alignItems: 'center', justifyContent: 'center' }}>
              <Image
                source={{ uri: assetUrl(b.logoUrl)! }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="contain"
                accessibilityLabel={`${b.name} logo`}
              />
            </View>
          ) : (
            <View
              style={{
                width: isTablet ? 72 : 60,
                height: isTablet ? 72 : 60,
                borderRadius: 18,
                backgroundColor: b.primaryColor,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="business" size={isTablet ? 36 : 28} color="#ffffff" />
            </View>
          )}
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Txt v="h2" center>{b.name}</Txt>
            <Txt v="muted" center>
              {ORG_TYPE_LABELS[b.orgType]} · {b.shortName}
            </Txt>
            <Txt v="small" center>
              {b.userCount} {Number(b.userCount) === 1 ? 'user' : 'users'}
            </Txt>
          </View>
          {/* Colour dots */}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: b.primaryColor, borderWidth: 2, borderColor: t.c.border }} />
            <Txt v="small" style={{ fontWeight: '600' }}>{b.primaryColor}</Txt>
            <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: b.accentColor, borderWidth: 2, borderColor: t.c.border }} />
            <Txt v="small" style={{ fontWeight: '600' }}>{b.accentColor}</Txt>
          </View>
        </View>
      </Card>

      {/* ── Brand ── */}
      <Section title="Brand">
        <Pressable
          onPress={uploadLogo}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            padding: 16,
            gap: 14,
            backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: t.c.border,
          })}
        >
          <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: t.c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            {b.logoUrl
              ? <Image source={{ uri: assetUrl(b.logoUrl)! }} style={{ width: 36, height: 36 }} resizeMode="contain" />
              : <Icon name="image-outline" size={22} color={t.c.link} />
            }
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="label">{b.logoUrl ? 'Change logo' : 'Upload logo'}</Txt>
            <Txt v="muted">{b.logoUrl ? 'Tap to replace' : 'PNG or JPG, shown in the app header'}</Txt>
          </View>
          <Icon name="chevron-forward" size={18} color={t.c.muted} />
        </Pressable>

        <Pressable
          onPress={() => setBrandOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            padding: 16,
            gap: 14,
            backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
          })}
        >
          <View style={{ width: 44, height: 44, borderRadius: 12, overflow: 'hidden', flexDirection: 'row' }}>
            <View style={{ flex: 1, backgroundColor: b.primaryColor }} />
            <View style={{ flex: 1, backgroundColor: b.accentColor }} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="label">Name and colors</Txt>
            <Txt v="muted">{b.primaryColor} · {b.accentColor}</Txt>
          </View>
          <Icon name="chevron-forward" size={18} color={t.c.muted} />
        </Pressable>
      </Section>

      {/* ── Structure and positions ── */}
      <Section title="Structure and positions">
        {/* Org type */}
        <Row
          icon="business-outline"
          title="Type of organisation"
          subtitle={ORG_TYPE_LABELS[b.orgType]}
          chevron
          onPress={() => setTemplateOpen(true)}
        />
        {/* Structure levels — visual breadcrumb */}
        <Pressable
          onPress={() => setLevelsOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: t.c.border,
            padding: 16,
            gap: 8,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: t.c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="git-network-outline" size={20} color={t.c.link} />
            </View>
            <Txt v="label" style={{ flex: 1 }}>Structure levels</Txt>
            <Icon name="chevron-forward" size={18} color={t.c.muted} />
          </View>
          {/* Breadcrumb row */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingLeft: 46 }}>
            {levels.map((lv, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 20,
                  backgroundColor: t.c.primarySoft,
                  borderWidth: 1,
                  borderColor: t.c.border,
                }}>
                  <Txt v="small" style={{ color: t.c.link, fontWeight: '600' }}>{lv}</Txt>
                </View>
                {i < levels.length - 1 && (
                  <Icon name="chevron-forward" size={14} color={t.c.muted} />
                )}
              </View>
            ))}
          </View>
        </Pressable>

        <Row
          icon="ribbon-outline"
          title="Positions"
          subtitle={`${Object.keys(b.roleLabels).length - b.hiddenRoles.length} standard in use${b.positions.length ? ` · ${b.positions.length} own` : ''}`}
          chevron
          onPress={() => navigation.navigate('OrgPositions', { id })}
        />
        <Row icon="people-outline" title="People" subtitle={`${b.userCount} ${Number(b.userCount) === 1 ? 'user' : 'users'}`} chevron onPress={() => navigation.navigate('OrgUsers', { id })} />
        <Row icon="enter-outline" title="Visitors and reception" subtitle="Who registers, who books, SMS, case types" chevron onPress={() => navigation.navigate('VisitorSettings', { bankId: id })} />
        <Row icon="book-outline" title="User guide" subtitle="Pages, pictures and who sees them" chevron onPress={() => navigation.navigate('GuideSetup', { bankId: id })} />
        <Row icon="bulb-outline" title="Knowledge base" subtitle="Topics, who writes, review before publishing" chevron onPress={() => navigation.navigate('KnowledgeSetup', { bankId: id })} />
        <Row icon="chatbubbles-outline" title="Complaints and incidents" subtitle="Categories, days to resolve, escalation, SMS to customers" chevron onPress={() => navigation.navigate('ComplaintSetup', { bankId: id })} />
        <Row icon="library-outline" title="Document library" subtitle="Kinds of document, sign-off, who publishes" chevron onPress={() => navigation.navigate('DocumentSetup', { bankId: id })} />
        <Row icon="cube-outline" title="Assets" subtitle="Who manages the register, repair approval, categories and service intervals" chevron onPress={() => navigation.navigate('AssetSetup', { bankId: id })} />
        <Row icon="wallet-outline" title="Budget and expenses" subtitle="Expense approval, who sets budgets, budget year, categories" chevron onPress={() => navigation.navigate('BudgetSetup', { bankId: id })} />
        <Row icon="checkmark-done-outline" title="Approval types" subtitle="Kinds of request this organisation uses and who approves each" chevron onPress={() => navigation.navigate('ApprovalSetup', { bankId: id })} />
        <Row icon="speedometer-outline" title="KPIs and evaluation" subtitle="This organisation's KPIs, the KPIs of each position, the evaluation period" chevron onPress={() => navigation.navigate('PerformanceSetup', { bankId: id })} />
        <Row icon="people-circle-outline" title="Leave and attendance" subtitle="How attendance is recorded, who approves leave, who sees profiles" chevron onPress={() => navigation.navigate('PeopleSettings', { bankId: id })} />
        <Row icon="sparkles-outline" title="AI services and rules" subtitle="Paste keys for the AI services this organisation asked for; what the AI may read" chevron last onPress={() => navigation.navigate('AiSetup', { bankId: id })} />
      </Section>

      {/* ── Modules ── */}
      <Section title="Modules">
        <Row icon="text-outline" title="Names and descriptions of modules" subtitle="What this organisation calls each module, and the line under it" chevron onPress={() => navigation.navigate('ModuleTexts', { bankId: id })} />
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
  const t = useTheme();
  const [name, setName] = useState(bank.name);
  const [primary, setPrimary] = useState(bank.primaryColor);
  const [accent, setAccent] = useState(bank.accentColor);
  const [busy, setBusy] = useState(false);
  const bad = (v: string) => !/^#[0-9A-Fa-f]{6}$/.test(v.trim());
  const validPrimary = !bad(primary);
  const validAccent = !bad(accent);

  const save = async () => {
    setBusy(true);
    try {
      await onSave({ name: name.trim(), primaryColor: primary.trim(), accentColor: accent.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Name and colors">
      <View style={{ padding: 16, gap: 16 }}>
        <Field label="Organisation name" value={name} onChangeText={setName} autoCapitalize="words" />

        {/* Live preview card */}
        <View style={{ borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.border }}>
          <View style={{ height: 6, backgroundColor: validPrimary ? primary : t.c.border }} />
          <View style={{ padding: 16, backgroundColor: t.c.surface, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                backgroundColor: validPrimary ? primary : t.c.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <Icon name="business" size={20} color="#ffffff" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="label">{name || bank.name}</Txt>
                <Txt v="small">Preview</Txt>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1, height: 36, borderRadius: 8, backgroundColor: validPrimary ? primary : t.c.border, alignItems: 'center', justifyContent: 'center' }}>
                <Txt style={{ color: '#ffffff', fontSize: 13, fontWeight: '600' }}>Primary</Txt>
              </View>
              <View style={{ flex: 1, height: 36, borderRadius: 8, backgroundColor: validAccent ? accent : t.c.border, alignItems: 'center', justifyContent: 'center' }}>
                <Txt style={{ color: '#1A1100', fontSize: 13, fontWeight: '600' }}>Accent</Txt>
              </View>
            </View>
          </View>
        </View>

        {/* Color inputs with dot preview */}
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Main color (hex)"
                value={primary}
                onChangeText={setPrimary}
                autoCapitalize="none"
                placeholder="#0B2F5B"
                error={primary.length > 0 && bad(primary) ? 'Use a hex like #0B2F5B' : undefined}
              />
            </View>
            <View style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: validPrimary ? primary : t.c.border,
              marginBottom: 2,
              borderWidth: 2,
              borderColor: t.c.border,
            }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Accent color (hex)"
                value={accent}
                onChangeText={setAccent}
                autoCapitalize="none"
                placeholder="#F7941D"
                error={accent.length > 0 && bad(accent) ? 'Use a hex like #F7941D' : undefined}
              />
            </View>
            <View style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: validAccent ? accent : t.c.border,
              marginBottom: 2,
              borderWidth: 2,
              borderColor: t.c.border,
            }} />
          </View>
        </View>

        <Button
          title="Save"
          loading={busy}
          disabled={bad(primary) || bad(accent) || !name.trim()}
          onPress={save}
        />
      </View>
    </Sheet>
  );
}
