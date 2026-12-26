import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { api, assetUrl } from '../models/api';
import type { Me } from '../models/types';
import { useAuth } from '../controllers/AuthContext';
import { useTheme } from '../theme/theme';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Field,
  MoreDetails,
  Row,
  Screen,
  Section,
  Segmented,
  Select,
  Sheet,
  SwitchRow,
  Txt,
  formErrors,
  useToast,
} from '../components/index';
import { useAdminMeta } from './admin/hooks';
import { pushSupported, registerForPush } from '../services/push';
import { setCalendar, setLang, translate, tx } from '../i18n/index';
import { useOffline } from '../services/offline';

export function SettingsScreen({ navigation }: any) {
  const t = useTheme();
  const { me, reloadMe, signOut, biometricReady, biometricOn, setBiometric } = useAuth();
  const toast = useToast();
  const [editProfile, setEditProfile] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [labelReq, setLabelReq] = useState(false);

  const save = useMutation({
    mutationFn: (patch: Partial<Me['settings']>) => api('/me/settings', { method: 'PATCH', body: patch }),
    onSuccess: () => reloadMe(),
    onError: (e: any) => toast(e.message),
  });
  const offline = useOffline();
  if (!me) return null;
  const s = me.settings;
  const np: Record<string, boolean> = s.notificationPrefs ?? {};
  const { pending } = offline;
  const setPref = (key: string, on: boolean) => save.mutate({ notificationPrefs: { ...np, [key]: on } });

  return (
    <Screen>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={me.user.fullName} size={52} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="h3">{me.user.fullName}</Txt>
          <Txt v="muted">{me.user.email}</Txt>
          <Txt v="small">
            {me.user.roleLabel}
            {me.unit ? ` · ${me.unit.levelLabel}: ${me.unit.name}` : ''}
          </Txt>
        </View>
      </Card>

      <Section title="Profile">
        <Row icon="person-outline" title="Name and phone" subtitle={me.user.phone ?? 'No phone added'} chevron last onPress={() => setEditProfile(true)} />
      </Section>

      <Section title="Appearance">
        <View style={{ padding: 16, gap: 16 }}>
          <Segmented
            label="Theme"
            value={s.theme}
            onChange={(theme) => save.mutate({ theme })}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'Phone' },
            ]}
          />
          <Segmented
            label="Text size"
            value={s.fontSize}
            onChange={(fontSize) => save.mutate({ fontSize })}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'medium', label: 'Medium' },
              { value: 'large', label: 'Large' },
            ]}
          />
          <Segmented
            label="Language"
            value={s.language ?? 'en'}
            onChange={(language) => {
              setLang(language);
              save.mutate({ language });
            }}
            options={[
              { value: 'en', label: 'English' },
              { value: 'am', label: 'አማርኛ' },
            ]}
          />
          <Segmented
            label="Dates"
            value={s.calendar ?? 'gregorian'}
            onChange={(calendar) => {
              setCalendar(calendar);
              save.mutate({ calendar });
            }}
            options={[
              { value: 'gregorian', label: 'Gregorian' },
              { value: 'ethiopian', label: 'Ethiopian' },
              { value: 'both', label: 'Both' },
            ]}
          />
          <Txt v="small">Colors and logo come from your bank.</Txt>
        </View>
      </Section>

      {me.user.role !== 'super_admin' ? (
        <Section title="Notifications">
          {pushSupported ? (
            <SwitchRow
              title="Alerts on this phone"
              subtitle="Tasks, letters, reminders and messages"
              value={np.push !== false}
              onChange={async (on) => {
                setPref('push', on);
                if (on && (await registerForPush()) === 'denied') toast('Allow notifications for Bank Leadership in your phone settings');
              }}
            />
          ) : (
            <Row
              icon="phone-portrait-outline"
              title="Phone alerts"
              subtitle="Install the Android app to get alerts on your phone. Here you see them under the bell."
            />
          )}
          <SwitchRow
            title="Morning summary"
            subtitle="Around 7:30: what is on today"
            value={np.morningSummary !== false}
            onChange={(on) => setPref('morningSummary', on)}
          />
          <SwitchRow
            title="Appointment reminders"
            subtitle="Before each appointment, as you set it"
            value={np.reminders !== false}
            onChange={(on) => setPref('reminders', on)}
          />
          <SwitchRow
            title="Quiet at night"
            subtitle="No phone alerts from 22:00 to 06:00"
            value={!!np.quietHours}
            onChange={(on) => setPref('quietHours', on)}
            last
          />
        </Section>
      ) : null}

      <Section title="Security">
        <Row icon="key-outline" title="Change password" chevron onPress={() => navigation.navigate('ChangePassword')} />
        <Row
          icon="keypad-outline"
          title={me.user.hasPin ? 'Change PIN' : 'Set a PIN'}
          subtitle="Opens the app and confirms signing"
          chevron
          last={!(Platform.OS !== 'web' && biometricReady && me.user.hasPin)}
          onPress={() => navigation.navigate('SetPin')}
        />
        {Platform.OS !== 'web' && biometricReady && me.user.hasPin ? (
          <SwitchRow title="Unlock with fingerprint or face" value={biometricOn} onChange={setBiometric} last />
        ) : null}
      </Section>

      {me.user.role === 'bank_admin' ? (
        <Section title="Pilot">
          <Row
            icon="checkmark-done-circle-outline"
            title="Go-live checklist"
            subtitle="What is ready and what is missing"
            chevron
            onPress={() => navigation.navigate('GoLive')}
          />
          <Row
            icon="cloud-upload-outline"
            title="Import branches and people"
            subtitle="One Excel file for the whole structure"
            chevron
            onPress={() => navigation.navigate('Onboarding')}
          />
          <Row
            icon="pulse-outline"
            title="Who uses the app"
            subtitle="Active people per day and per module"
            chevron
            onPress={() => navigation.navigate('PilotUsage')}
          />
          <Row icon="chatbox-ellipses-outline" title="Feedback from users" chevron last onPress={() => navigation.navigate('FeedbackAdmin')} />
        </Section>
      ) : me.user.role === 'super_admin' ? (
        <Section title="Pilot">
          <Row icon="chatbox-ellipses-outline" title="Feedback from all banks" chevron last onPress={() => navigation.navigate('FeedbackAdmin')} />
        </Section>
      ) : (
        <Section title="Help us improve">
          <Row
            icon="chatbox-ellipses-outline"
            title="Send feedback"
            subtitle="A problem, an idea, or what works well"
            chevron
            last
            onPress={() => navigation.navigate('Feedback')}
          />
        </Section>
      )}

      {me.bank ? (
        <Section title="Bank">
          <Row icon="business-outline" title={me.bank.name} subtitle={tx('Code {0}', me.bank.shortName)} last={me.user.role !== 'bank_admin'} />
          {me.user.role === 'bank_admin' ? (
            <>
              <Row
                icon="link-outline"
                title="Connections"
                subtitle="SMS, Telegram, Microsoft 365 and AI services"
                chevron
                onPress={() => navigation.navigate('Connections')}
              />
              <Row
                icon="book-outline"
                title="User guide"
                subtitle="Pages, pictures and who sees them"
                chevron
                onPress={() => navigation.navigate('GuideSetup')}
              />
              <Row
                icon="bulb-outline"
                title="Knowledge base"
                subtitle="Topics, who writes, review before publishing"
                chevron
                onPress={() => navigation.navigate('KnowledgeSetup')}
              />
              <Row
                icon="chatbubbles-outline"
                title="Complaints and incidents"
                subtitle="Categories, days to resolve, escalation, SMS to customers"
                chevron
                onPress={() => navigation.navigate('ComplaintSetup')}
              />
              <Row
                icon="library-outline"
                title="Document library"
                subtitle="Kinds of document, sign-off, who publishes"
                chevron
                onPress={() => navigation.navigate('DocumentSetup')}
              />
              <Row
                icon="cube-outline"
                title="Assets"
                subtitle="Who manages the register, repair approval, categories and service intervals"
                chevron
                onPress={() => navigation.navigate('AssetSetup')}
              />
              <Row
                icon="wallet-outline"
                title="Budget and expenses"
                subtitle="Expense approval, who sets budgets, budget year, categories"
                chevron
                onPress={() => navigation.navigate('BudgetSetup')}
              />
              <Row
                icon="checkmark-done-outline"
                title="Approval types"
                subtitle="Kinds of request and who approves each, step by step"
                chevron
                onPress={() => navigation.navigate('ApprovalSetup')}
              />
              <Row
                icon="speedometer-outline"
                title="KPIs and evaluation"
                subtitle="KPIs, KPIs of each position, evaluation period and ratings"
                chevron
                onPress={() => navigation.navigate('PerformanceSetup')}
              />
              <Row
                icon="people-circle-outline"
                title="Leave and attendance"
                subtitle="Attendance method, working hours, leave approval and types"
                chevron
                onPress={() => navigation.navigate('PeopleSettings')}
              />
              <Row
                icon="enter-outline"
                title="Visitors and reception"
                subtitle="Who registers, who books, SMS, case types, report"
                chevron
                onPress={() => navigation.navigate('VisitorSettings')}
              />
              <Row
                icon="stats-chart-outline"
                title="Branch data"
                subtitle="KPIs, weekly file, column names, visit checklist"
                chevron
                onPress={() => navigation.navigate('BranchSettings')}
              />
              <Row
                icon="pricetag-outline"
                title="Request a role name change"
                subtitle="The Super Admin approves it"
                chevron
                last
                onPress={() => setLabelReq(true)}
              />
            </>
          ) : null}
        </Section>
      ) : null}

      <View style={{ marginTop: 8 }}>
        <Button title="Sign out" variant="secondary" icon="log-out-outline" onPress={() => setConfirmOut(true)} />
      </View>
      <Txt v="small" center>
        Bank Leadership Platform · version 3.2
      </Txt>

      {me.user.role === 'bank_admin' ? <LabelRequestSheet visible={labelReq} onClose={() => setLabelReq(false)} /> : null}
      <ProfileSheet visible={editProfile} onClose={() => setEditProfile(false)} me={me} onSaved={reloadMe} />
      <Sheet visible={confirmOut} onClose={() => setConfirmOut(false)} title="Sign out?">
        <View style={{ padding: 16, gap: 10 }}>
          <Txt v="muted">You will need your email and password to sign in again.</Txt>
          {pending.length ? (
            <Banner text={`${pending.length} ${translate('changes made without internet have not been sent yet. Signing out deletes them.')}`} />
          ) : null}
          <Button title="Sign out" variant="danger" onPress={signOut} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirmOut(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}

function ProfileSheet({ visible, onClose, me, onSaved }: { visible: boolean; onClose: () => void; me: Me; onSaved: () => Promise<any> }) {
  const toast = useToast();
  const [name, setName] = useState(me.user.fullName);
  const [phone, setPhone] = useState(me.user.phone ?? '');
  const [err, setErr] = useState<{ banner: string; fields: Record<string, string> } | null>(null);
  const m = useMutation({
    mutationFn: () => api('/me/profile', { method: 'PATCH', body: { fullName: name.trim(), phone: phone.trim() || null } }),
    onSuccess: async () => {
      await onSaved();
      toast('Profile saved');
      onClose();
    },
    onError: (e) => setErr(formErrors(e)),
  });
  return (
    <Sheet visible={visible} onClose={onClose} title="Name and phone">
      <View style={{ padding: 16, gap: 14 }}>
        <Banner text={err?.banner} />
        <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" error={err?.fields.fullName} />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" optional error={err?.fields.phone} />
        <Button title="Save" onPress={() => m.mutate()} loading={m.isPending} />
      </View>
    </Sheet>
  );
}

function LabelRequestSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const meta = useAdminMeta();
  const [roleKey, setRoleKey] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api('/admin/label-requests', { body: { roleKey, label: label.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: () => {
      toast('Request sent');
      setRoleKey(null);
      setLabel('');
      setReason('');
      onClose();
    },
    onError: (e: any) => setErr(e.message),
  });
  const options = Object.entries(meta.data?.roleLabels ?? {}).map(([value, l]) => ({ value, label: l }));
  return (
    <Sheet visible={visible} onClose={onClose} title="Role name change">
      <View style={{ padding: 16, gap: 14 }}>
        <Banner text={err} />
        <Select label="Role" value={roleKey} options={options} onChange={setRoleKey} />
        <Field label="New name" value={label} onChangeText={setLabel} autoCapitalize="words" placeholder="For example Customer Operation Manager" />
        <MoreDetails label="Reason">
          <Field label="Reason" value={reason} onChangeText={setReason} optional multiline />
        </MoreDetails>
        <Button title="Send request" disabled={!roleKey || label.trim().length < 2} onPress={() => m.mutate()} loading={m.isPending} />
      </View>
    </Sheet>
  );
}

export { assetUrl };
