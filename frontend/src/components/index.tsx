import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../theme/theme';
import { tChildren, translate, useLang } from '../i18n/index';
import { BP } from '../theme/responsive';

// Lazy-load createPortal only on web — avoids bundling react-dom on native.
const _portalCreate: ((children: React.ReactNode, container: Element) => React.ReactPortal) | null =
  Platform.OS === 'web' ? (require('react-dom') as typeof import('react-dom')).createPortal : null;

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export const Icon = ({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) => {
  const t = useTheme();
  return <Ionicons name={name} size={size} color={color ?? t.c.text} />;
};

// ---------- Text ----------
type Variant = 'title' | 'h2' | 'h3' | 'body' | 'muted' | 'label' | 'small';
export function Txt({
  v = 'body',
  color,
  style,
  children,
  numberOfLines,
  center,
  selectable,
}: {
  selectable?: boolean;
  v?: Variant;
  color?: string;
  style?: StyleProp<TextStyle>;
  children: React.ReactNode;
  numberOfLines?: number;
  center?: boolean;
}) {
  const t = useTheme();
  useLang(); // re-render when the language changes
  const base: Record<Variant, TextStyle> = {
    title: { fontSize: t.f.xxl, fontWeight: '700', color: t.c.text, lineHeight: Math.round(t.f.xxl * 1.2) },
    h2: { fontSize: t.f.xl, fontWeight: '700', color: t.c.text },
    h3: { fontSize: t.f.lg, fontWeight: '600', color: t.c.text },
    body: { fontSize: t.f.md, color: t.c.text, lineHeight: Math.round(t.f.md * 1.45) },
    muted: { fontSize: t.f.sm, color: t.c.muted, lineHeight: Math.round(t.f.sm * 1.45) },
    label: { fontSize: t.f.sm, fontWeight: '600', color: t.c.text },
    small: { fontSize: t.f.xs, color: t.c.muted },
  };
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[base[v], color ? { color } : null, center ? { textAlign: 'center' } : null, style]}>
      {selectable ? children : tChildren(children)}
    </Text>
  );
}

// ---------- Layout ----------
/** Something every screen shows at the top (the app sets the offline bar here). */
let ScreenTop: React.ComponentType | null = null;
export const setScreenTop = (c: React.ComponentType | null) => {
  ScreenTop = c;
};

export function Screen({
  children,
  scroll = true,
  footer,
  padded = true,
  refreshControl,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  footer?: React.ReactNode;
  padded?: boolean;
  refreshControl?: React.ReactElement<any>;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= BP.md;
  const hPad = padded ? (isTablet ? 24 : 16) : 0;
  const inner: ViewStyle = { paddingHorizontal: hPad, paddingTop: hPad, gap: 16 };
  // On wide screens centre content in a max-width column
  const contentWrapper: ViewStyle =
    width >= BP.lg
      ? { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 860 }
      : isTablet
        ? { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 680 }
        : { flex: 1 };
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1, backgroundColor: t.c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {ScreenTop ? <ScreenTop /> : null}
        <View style={contentWrapper}>
          {scroll ? (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={[inner, { paddingBottom: 40 }]}
              keyboardShouldPersistTaps="handled"
              refreshControl={refreshControl}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={[{ flex: 1 }, inner]}>{children}</View>
          )}
          {footer ? (
            <View
              style={{ paddingHorizontal: hPad, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.border, backgroundColor: t.c.surface, gap: 10 }}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const s: ViewStyle = {
    backgroundColor: t.c.surface,
    borderRadius: t.r.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.c.border,
    padding: 16,
    gap: 8,
  };
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }, style]} accessibilityRole="button">
        {children}
      </Pressable>
    );
  return <View style={[s, style]}>{children}</View>;
}

export function Section({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <Txt v="small" style={{ textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: '600', color: t.c.muted }}>
            {title}
          </Txt>
          {action}
        </View>
      ) : null}
      <View style={{ backgroundColor: t.c.surface, borderRadius: t.r.md, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.border, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  );
}

export function Row({
  title,
  subtitle,
  icon,
  iconColor,
  right,
  onPress,
  chevron,
  danger,
  last,
}: {
  title: string;
  subtitle?: string | null;
  icon?: IconName;
  iconColor?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  danger?: boolean;
  last?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({
        minHeight: 56,
        paddingHorizontal: 16,
        paddingVertical: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: t.c.border,
      })}
    >
      {icon ? (
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            backgroundColor: danger ? t.c.dangerSoft : t.c.primarySoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} size={20} color={danger ? t.c.danger : (iconColor ?? t.c.link)} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt color={danger ? t.c.danger : undefined} numberOfLines={2}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="muted" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron-forward" size={18} color={t.c.muted} /> : null}
    </Pressable>
  );
}

// ---------- Buttons ----------
export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  small,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  small?: boolean;
}) {
  const t = useTheme();
  const bg = { primary: t.c.primary, accent: t.c.accent, secondary: t.c.surface, ghost: 'transparent', danger: t.c.danger }[variant];
  const fg = { primary: t.c.onPrimary, accent: '#1A1100', secondary: t.c.link, ghost: t.c.link, danger: '#FFFFFF' }[variant];
  const off = disabled || loading;
  useLang();
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => ({
        minHeight: small ? 40 : 52,
        paddingHorizontal: small ? 14 : 20,
        borderRadius: t.r.md,
        backgroundColor: bg,
        borderWidth: variant === 'secondary' ? 1 : 0,
        borderColor: t.c.border,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        opacity: off ? 0.55 : pressed ? 0.85 : 1,
      })}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={small ? 18 : 20} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: small ? t.f.sm : t.f.md, fontWeight: '600' }}>{translate(title)}</Text>
    </Pressable>
  );
}

export function IconButton({ name, onPress, label, color }: { name: IconName; onPress: () => void; label: string; color?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => ({ padding: 8, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={name} color={color} />
    </Pressable>
  );
}

// ---------- Inputs ----------
export function Field({
  label,
  value,
  onChangeText,
  error,
  hint,
  optional,
  secure,
  keyboardType,
  autoCapitalize = 'sentences',
  placeholder,
  multiline,
  maxLength,
  autoFocus,
  onSubmitEditing,
  autoComplete,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  error?: string;
  hint?: string;
  optional?: boolean;
  secure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  onSubmitEditing?: () => void;
  autoComplete?: any;
}) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label">
        {label}
        {optional ? <Txt v="small"> (optional)</Txt> : null}
      </Txt>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: t.c.surface,
          borderRadius: t.r.md,
          borderWidth: focused ? 2 : 1,
          borderColor: error ? t.c.danger : focused ? t.c.link : t.c.border,
          paddingHorizontal: focused ? 13 : 14,
        }}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          secureTextEntry={secure && !show}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={!secure && autoCapitalize !== 'none'}
          autoComplete={autoComplete}
          placeholder={placeholder ? translate(placeholder) : undefined}
          placeholderTextColor={t.c.muted}
          multiline={multiline}
          maxLength={maxLength}
          autoFocus={autoFocus}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label || placeholder || undefined}
          style={{
            flex: 1,
            minHeight: multiline ? 96 : 50,
            fontSize: Math.max(16, t.f.md),
            color: t.c.text,
            paddingVertical: 12,
            textAlignVertical: multiline ? 'top' : 'center',
            ...(Platform.OS === 'web' ? ({ outlineColor: '#4A90E2', outlineWidth: 2 } as any) : null),
          }}
        />
        {secure ? (
          <IconButton name={show ? 'eye-off-outline' : 'eye-outline'} label={show ? 'Hide' : 'Show'} onPress={() => setShow(!show)} color={t.c.muted} />
        ) : null}
      </View>
      {error ? (
        <Txt v="small" color={t.c.danger}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt v="small">{hint}</Txt>
      ) : null}
    </View>
  );
}

export interface Option {
  value: string;
  label: string;
  sub?: string;
  indent?: number;
}

/** A picker that opens a full list in a bottom sheet: easier to use with a thumb than a dropdown. */
export function Select({
  label,
  value,
  options,
  onChange,
  error,
  optional,
  placeholder = 'Choose…',
}: {
  label: string;
  value: string | null;
  options: Option[];
  onChange: (v: string) => void;
  error?: string;
  optional?: boolean;
  placeholder?: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const selected = options.find((o) => o.value === value);
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label">
        {label}
        {optional ? <Txt v="small"> (optional)</Txt> : null}
      </Txt>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="combobox"
        accessibilityLabel={`${label}: ${selected?.label ?? 'not chosen'}`}
        style={{
          minHeight: 50,
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: t.c.surface,
          borderRadius: t.r.md,
          borderWidth: 1,
          borderColor: error ? t.c.danger : t.c.border,
          paddingHorizontal: 14,
          gap: 8,
        }}
      >
        <Txt style={{ flex: 1 }} color={selected ? t.c.text : t.c.muted} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Txt>
        <Icon name="chevron-down" size={18} color={t.c.muted} />
      </Pressable>
      {error ? (
        <Txt v="small" color={t.c.danger}>
          {error}
        </Txt>
      ) : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        {options.length > 8 ? (
          <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            <Field label="Search" value={q} onChangeText={setQ} autoCapitalize="none" placeholder="Type to filter" />
          </View>
        ) : null}
        <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
          {shown.map((o, i) => (
            <Pressable
              key={o.value}
              onPress={() => {
                onChange(o.value);
                setOpen(false);
                setQ('');
              }}
              style={({ pressed }) => ({
                minHeight: 52,
                paddingVertical: 10,
                paddingRight: 16,
                paddingLeft: 16 + (o.indent ?? 0) * 18,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
                borderBottomWidth: i === shown.length - 1 ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: t.c.border,
              })}
            >
              <View style={{ flex: 1 }}>
                <Txt>{o.label}</Txt>
                {o.sub ? <Txt v="small">{o.sub}</Txt> : null}
              </View>
              {o.value === value ? <Icon name="checkmark" color={t.c.link} /> : null}
            </Pressable>
          ))}
          {!shown.length ? (
            <View style={{ padding: 24 }}>
              <Txt v="muted" center>
                Nothing matches
              </Txt>
            </View>
          ) : null}
        </ScrollView>
      </Sheet>
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt v="label">{label}</Txt> : null}
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: t.c.surfaceAlt, borderRadius: t.r.md, padding: 4, gap: 4 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: t.r.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? t.c.surface : 'transparent',
              }}
            >
              <Txt v="label" color={on ? t.c.link : t.c.muted}>
                {o.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SwitchRow({
  title,
  subtitle,
  value,
  onChange,
  last,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}) {
  const t = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      last={last}
      onPress={() => onChange(!value)}
      right={<Switch value={value} onValueChange={onChange} trackColor={{ true: t.c.primary, false: t.c.border }} thumbColor="#FFFFFF" />}
    />
  );
}

/** Choose one (value), or several (selected: the chosen values; onChange toggles one). */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  selected,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  selected?: T[];
}) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((o) => {
        const on = selected ? selected.includes(o.value) : o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{
              minHeight: 38,
              paddingHorizontal: 14,
              borderRadius: 19,
              justifyContent: 'center',
              backgroundColor: on ? t.c.primary : t.c.surface,
              borderWidth: 1,
              borderColor: on ? t.c.primary : t.c.border,
            }}
          >
            <Txt v="label" color={on ? t.c.onPrimary : t.c.text}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ---------- Feedback ----------
export function Badge({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'good' | 'bad' | 'accent' | 'primary' }) {
  const t = useTheme();
  const map = {
    neutral: [t.c.surfaceAlt, t.c.muted],
    good: [t.c.successSoft, t.c.success],
    bad: [t.c.dangerSoft, t.c.danger],
    accent: [t.c.accentSoft, t.dark ? t.c.accent : '#7A4300'],
    primary: [t.c.primarySoft, t.c.link],
  }[tone];
  return (
    <View style={{ backgroundColor: map[0], borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'center' }}>
      <Txt v="small" color={map[1]} style={{ fontWeight: '600' }}>
        {text}
      </Txt>
    </View>
  );
}

export function Banner({ text, tone = 'bad' }: { text: string | null | undefined; tone?: 'bad' | 'info' | 'good' }) {
  const t = useTheme();
  if (!text) return null;
  const bg = tone === 'bad' ? t.c.dangerSoft : tone === 'good' ? t.c.successSoft : t.c.primarySoft;
  const fg = tone === 'bad' ? t.c.danger : tone === 'good' ? t.c.success : t.c.link;
  return (
    <View style={{ backgroundColor: bg, borderRadius: t.r.md, padding: 12, flexDirection: 'row', gap: 10, alignItems: 'flex-start' }} accessibilityRole="alert">
      <Icon name={tone === 'bad' ? 'alert-circle' : tone === 'good' ? 'checkmark-circle' : 'information-circle'} size={20} color={fg} />
      <Txt style={{ flex: 1 }} color={fg}>
        {text}
      </Txt>
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: 28, gap: 10 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={30} color={t.c.link} />
      </View>
      <Txt v="h3" center>
        {title}
      </Txt>
      {body ? (
        <Txt v="muted" center>
          {body}
        </Txt>
      ) : null}
      {action ? <View style={{ marginTop: 6, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, backgroundColor: t.c.bg }}>
      <ActivityIndicator size="large" color={t.c.link} />
    </View>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const t = useTheme();
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.c.onPrimary, fontWeight: '700', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

// Tracks the z-index level so nested sheets (e.g. Select inside Sheet) always render on top.
const SheetZIndexCtx = createContext(900);

/** Bottom sheet: slides up from the bottom, closes on the backdrop.
 *  On web, uses a fixed-position overlay instead of Modal so nested sheets
 *  (a Select opened inside a Sheet) stack correctly and can't escape the viewport. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const t = useTheme();
  const parentZ = useContext(SheetZIndexCtx);
  const myZ = parentZ + 100;

  const sheetHeader = (
    <>
      <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.c.border, marginBottom: 4 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
        <Txt v="h3" style={{ flex: 1 }}>
          {title}
        </Txt>
        <IconButton name="close" label="Close" onPress={onClose} />
      </View>
    </>
  );

  if (Platform.OS === 'web') {
    if (!visible) return null;
    // Expo dev server doesn't inject the static HTML template, so the portal target may be missing.
    // Create it on the fly if needed so the sheet always escapes the React component tree.
    const portalEl = (() => {
      if (typeof document === 'undefined') return null;
      let el = document.getElementById('sheet-portal');
      if (!el) {
        el = document.createElement('div');
        el.id = 'sheet-portal';
        document.body.appendChild(el);
      }
      return el;
    })();
    const overlay = (
      <SheetZIndexCtx.Provider value={myZ}>
        <View
          style={[
            StyleSheet.absoluteFill,
            { position: 'fixed' as any, zIndex: myZ, justifyContent: 'flex-end', alignItems: 'center' } as any,
          ]}
        >
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} onPress={onClose} accessibilityLabel="Close" />
          <SafeAreaView
            edges={['bottom']}
            style={
              {
                width: '100%',
                maxWidth: 520,
                maxHeight: '90%',
                backgroundColor: t.c.surface,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                paddingTop: 8,
                overflow: 'hidden',
              } as any
            }
          >
            {sheetHeader}
            <ScrollView keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </SafeAreaView>
        </View>
      </SheetZIndexCtx.Provider>
    );
    return portalEl && _portalCreate ? _portalCreate(overlay, portalEl) : overlay;
  }

  return (
    <SheetZIndexCtx.Provider value={myZ}>
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} onPress={onClose} accessibilityLabel="Close" />
          <SafeAreaView
            edges={['bottom']}
            style={{ width: '100%', maxWidth: 520, maxHeight: '90%', backgroundColor: t.c.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 8 }}
          >
            {sheetHeader}
            <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </SheetZIndexCtx.Provider>
  );
}

/** Optional fields sit here, closed by default, so forms show only what is required. */
export function MoreDetails({ children, label = 'More details', defaultOpen = false }: { children: React.ReactNode; label?: string; defaultOpen?: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={{ gap: 14 }}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={t.c.link} />
        <Txt v="label" color={t.c.link}>
          {label}
        </Txt>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

// ---------- Toast ----------
const ToastCtx = createContext<(msg: string) => void>(() => {});
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 96, alignItems: 'center' }}>
          <View
            style={{ backgroundColor: t.dark ? '#EEF2F7' : '#0E1B2C', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, maxWidth: 480 }}
            accessibilityLiveRegion="polite"
          >
            <Txt color={t.dark ? '#0E1B2C' : '#FFFFFF'}>{msg}</Txt>
          </View>
        </View>
      ) : null}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Turn an API error into per-field messages plus one banner message. */
export function formErrors(err: any): { banner: string; fields: Record<string, string> } {
  const fields: Record<string, string> = err?.fields ?? {};
  return { banner: err?.message ?? 'Something went wrong. Please try again.', fields };
}

/** Form error state; `bind` clears a field's error as soon as the person changes that field. */
export function useFormState() {
  const [err, setErr] = useState<{ banner: string; fields: Record<string, string> } | null>(null);
  const bind =
    <T,>(key: string, setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setErr((e) => (e && e.fields[key] ? { banner: e.banner, fields: { ...e.fields, [key]: '' } } : e));
    };
  return { err, setErr, bind };
}
