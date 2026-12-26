import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useAuth } from '../../controllers/AuthContext';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Field, Icon, Screen, Section, Txt, formErrors, useFormState, type IconName } from '../../components/index';

const DEMO_ACCOUNTS: { role: string; email: string; password: string; icon: IconName }[] = [
  { role: 'Super Admin',        email: 'super@platform.local',        password: 'SuperAdmin2026', icon: 'shield-checkmark-outline' },
  { role: 'Bank Admin',         email: 'bank.admin@demo.bank',         password: 'Welcome2026',    icon: 'business-outline' },
  { role: 'Regional Director',  email: 'regional.director@demo.bank',  password: 'Welcome2026',    icon: 'git-network-outline' },
  { role: 'Area Manager',       email: 'area.manager@demo.bank',       password: 'Welcome2026',    icon: 'map-outline' },
  { role: 'Area Officer',       email: 'area.officer@demo.bank',       password: 'Welcome2026',    icon: 'location-outline' },
  { role: 'Branch Manager',     email: 'branch.manager@demo.bank',     password: 'Welcome2026',    icon: 'home-outline' },
  { role: 'Branch Supervisor',  email: 'branch.supervisor@demo.bank',  password: 'Welcome2026',    icon: 'people-outline' },
  { role: 'Branch Officer',     email: 'branch.officer@demo.bank',     password: 'Welcome2026',    icon: 'person-outline' },
  { role: 'Assistant',          email: 'assistant@demo.bank',          password: 'Welcome2026',    icon: 'reader-outline' },
  { role: 'Reception',          email: 'reception@demo.bank',          password: 'Welcome2026',    icon: 'enter-outline' },
  { role: 'Data Uploader',      email: 'data.uploader@demo.bank',      password: 'Welcome2026',    icon: 'cloud-upload-outline' },
];

export function LoginScreen() {
  const t = useTheme();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (!email.trim()) fields.email = 'Enter your work email';
    if (!password) fields.password = 'Enter your password';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    setErr(null);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (acc: (typeof DEMO_ACCOUNTS)[0]) => {
    setLoadingEmail(acc.email);
    setErr(null);
    try {
      await signIn(acc.email, acc.password);
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setLoadingEmail(null);
    }
  };

  const anyBusy = busy || loadingEmail !== null;

  return (
    <Screen>
      {/* Header */}
      <View style={{ alignItems: 'center', gap: 12, paddingTop: Platform.OS === 'web' ? 48 : 36, paddingBottom: 8 }}>
        <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="business" size={32} color={t.c.onPrimary} />
        </View>
        <Txt v="title" center>Bank Leadership</Txt>
        <Txt v="muted" center>Tap any account below to sign in instantly</Txt>
      </View>

      {/* Demo accounts */}
      <Section title="Demo Accounts — tap to sign in">
        {DEMO_ACCOUNTS.map((acc, i) => {
          const isLoading = loadingEmail === acc.email;
          return (
            <Pressable
              key={acc.email}
              onPress={() => !anyBusy && quickLogin(acc)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 16,
                paddingVertical: 12,
                gap: 12,
                backgroundColor: pressed && !anyBusy ? t.c.border : 'transparent',
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: t.c.border,
                opacity: anyBusy && !isLoading ? 0.4 : 1,
              })}
            >
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: t.c.primary + '1A', alignItems: 'center', justifyContent: 'center' }}>
                {isLoading
                  ? <Icon name="sync-outline" size={18} color={t.c.primary} />
                  : <Icon name={acc.icon} size={18} color={t.c.primary} />
                }
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="body" style={{ fontWeight: '600' }}>{acc.role}</Txt>
                <Txt v="small" style={{ color: t.c.muted }}>{acc.email}</Txt>
              </View>
              <Icon name="chevron-forward" size={16} color={t.c.muted} />
            </Pressable>
          );
        })}
      </Section>

      {/* Password hint */}
      <View style={{ paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="key-outline" size={14} color={t.c.muted} />
        <Txt v="small" style={{ color: t.c.muted }}>
          Super Admin: <Txt v="small" style={{ fontWeight: '700', color: t.c.text }}>SuperAdmin2026</Txt>
          {'   '}All others: <Txt v="small" style={{ fontWeight: '700', color: t.c.text }}>Welcome2026</Txt>
        </Txt>
      </View>

      {/* Manual sign-in */}
      <Section title="Or sign in manually">
        <View style={{ padding: 16, gap: 0 }}>
          <Banner text={err?.banner} />
          <Field
            label="Work email"
            value={email}
            onChangeText={bind('email', setEmail)}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            error={err?.fields.email}
          />
          <Field
            label="Password"
            value={password}
            onChangeText={bind('password', setPassword)}
            secure
            autoCapitalize="none"
            autoComplete="password"
            error={err?.fields.password}
            onSubmitEditing={submit}
          />
          <Button title="Sign in" onPress={submit} loading={busy} />
          <View style={{ height: 8 }} />
          <Txt v="small" center>Forgot your password? Ask your Bank Admin to reset it.</Txt>
        </View>
      </Section>
    </Screen>
  );
}
