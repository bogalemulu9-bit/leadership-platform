import {
  AI_DATA_AREAS,
  AI_DATA_LABELS,
  AI_FEATURE_KEYS,
  AI_FEATURE_LABELS,
  type AiDataArea,
  type AiDataLevel,
  type AiFeatureKey,
  type AiPreset,
} from '@blp/shared';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import {
  Badge,
  Banner,
  Button,
  Chips,
  Field,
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
} from '../../components/index';

interface Service {
  id: string;
  name: string;
  provider: AiPreset['provider'];
  providerLabel: string;
  baseUrl: string | null;
  model: string | null;
  apiKey: string | null;
  unreadable: boolean;
  isLocal: boolean;
  priority: number;
  enabled: boolean;
  status: string | null;
}
interface Setup {
  policy: { enabled: boolean; features: Record<AiFeatureKey, boolean>; dailyLimit: number; data: Record<AiDataArea, AiDataLevel> };
  connections: Service[];
  presets: AiPreset[];
}

/**
 * The AI services and rules of one organisation. The organisation admin opens it from Connections;
 * the Super Admin from the organisation (route.params.bankId), on the organisation's request.
 */
export function AiSetupScreen({ route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/ai` : '/connections/ai';
  const setupPath = bankId ? base : `${base}/setup`;
  const q = useQuery({ queryKey: ['ai-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(setupPath).then((r) => r.data) });
  const [editing, setEditing] = useState<(Partial<Service> & { preset?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ai-setup'] });
    qc.invalidateQueries({ queryKey: ['ai-status'] });
  };
  const act = async (key: string, fn: () => Promise<any>, msg: (r: any) => string) => {
    setBusy(key);
    setError(null);
    try {
      const r = await fn();
      refresh();
      toast(msg(r));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const policy = (body: any, msg = 'Saved') =>
    act(
      'policy',
      () => api(`${base}/policy`, { method: 'PUT', body }),
      () => msg,
    );
  const services = d.connections;

  return (
    <Screen>
      <Banner text={error} />
      <Txt v="small">
        Connect any AI service: a free one (OpenRouter, Gemini or Groq free tiers), a paid one, or one on your own server, where data never leaves. Paste the
        key the service gives you. If the first service fails or is busy, the next one is used.
      </Txt>

      <Section title="AI services, in order">
        {services.length ? (
          services.map((s, i) => (
            <Row
              key={s.id}
              icon={s.isLocal ? 'server-outline' : 'cloud-outline'}
              title={`${i + 1}. ${s.name}`}
              subtitle={[
                s.model,
                s.isLocal ? translate('Own server: data stays inside') : translate('Cloud: names hidden'),
                s.unreadable ? translate('Paste the key again') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              right={
                !s.enabled ? (
                  <Badge text={translate('Off')} />
                ) : s.status === 'ok' ? (
                  <Badge text={translate('Works')} tone="good" />
                ) : s.status ? (
                  <Badge text={translate('Error')} tone="bad" />
                ) : undefined
              }
              chevron
              last={i === services.length - 1}
              onPress={() => setEditing({ ...s })}
            />
          ))
        ) : (
          <Row title="No AI service yet" subtitle="Add one below. Until then the AI features are off." last />
        )}
      </Section>
      <Button title="Add an AI service" icon="add" onPress={() => setEditing({ preset: '' })} />

      <Section title="What the AI may do">
        <SwitchRow title="AI assistant on" value={d.policy.enabled} onChange={(v) => policy({ enabled: v }, v ? 'AI assistant on' : 'AI assistant off')} />
        {AI_FEATURE_KEYS.map((f, i) => (
          <SwitchRow
            key={f}
            title={AI_FEATURE_LABELS[f]}
            value={d.policy.features[f]}
            onChange={(v) => policy({ features: { [f]: v } })}
            last={i === AI_FEATURE_KEYS.length - 1}
          />
        ))}
      </Section>
      <LimitField value={d.policy.dailyLimit} onSave={(n) => policy({ dailyLimit: n })} />

      <Section title="Which data the AI may read">
        <View style={{ padding: 14, gap: 14 }}>
          <Txt v="small">
            Off: never. Own server: only an AI on your own server may read it. Cloud: a cloud AI may read it too, with names, emails and phone numbers hidden.
            Each person can also switch areas off for themselves. Notes, staff records and mail are never read.
          </Txt>
          {AI_DATA_AREAS.map((a) => (
            <View key={a} style={{ gap: 6 }}>
              <Txt v="label">{AI_DATA_LABELS[a]}</Txt>
              <Segmented
                options={[
                  { value: 'off', label: translate('Off') },
                  { value: 'local', label: translate('Own server') },
                  { value: 'cloud', label: translate('Cloud') },
                ]}
                value={d.policy.data[a]}
                onChange={(v) => policy({ data: { [a]: v } })}
              />
            </View>
          ))}
        </View>
      </Section>
      <Txt v="small" center color={t.c.muted}>
        Every change is recorded in the activity log. Keys are encrypted and never shown again.
      </Txt>

      <ServiceSheet
        value={editing}
        presets={d.presets}
        base={base}
        busy={busy}
        count={services.length}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          refresh();
        }}
        act={act}
      />
    </Screen>
  );
}

function LimitField({ value, onSave }: { value: number; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Field
          label="AI requests per person per day"
          value={v}
          onChangeText={setV}
          keyboardType="number-pad"
          hint="Keep it low for a free service with a daily limit."
        />
      </View>
      <Button title="Save" small variant="secondary" disabled={String(value) === v} onPress={() => onSave(Math.max(1, Math.min(1000, Number(v) || 30)))} />
    </View>
  );
}

/** Add or change one service: choose a ready-made one, paste the key, pick the model. */
function ServiceSheet({
  value,
  presets,
  base,
  busy,
  count,
  onClose,
  onSaved,
  act,
}: {
  value: (Partial<Service> & { preset?: string }) | null;
  presets: AiPreset[];
  base: string;
  busy: string | null;
  count: number;
  onClose: () => void;
  onSaved: () => void;
  act: (key: string, fn: () => Promise<any>, msg: (r: any) => string) => Promise<void>;
}) {
  const toast = useToast();
  const [preset, setPreset] = useState('');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [isLocal, setIsLocal] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [models, setModels] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isNew = !!value && !value.id;
  useEffect(() => {
    if (!value) return;
    setPreset(value.preset ?? '');
    setName(value.name ?? '');
    setBaseUrl(value.baseUrl ?? '');
    setApiKey('');
    setModel(value.model ?? '');
    setIsLocal(!!value.isLocal);
    setEnabled(value.enabled ?? true);
    setModels([]);
    setErr(null);
  }, [value]);
  if (!value) return null;
  const p = presets.find((x) => x.key === preset);
  const provider = value.id ? value.provider! : (p?.provider ?? 'compatible');
  const choose = (k: string) => {
    const x = presets.find((y) => y.key === k);
    setPreset(k);
    if (!x) return;
    setName(x.key === 'custom' ? '' : x.label.replace(/ \(.*\)$/, ''));
    setBaseUrl(x.baseUrl ?? '');
    setModel(x.model ?? '');
    setIsLocal(!!x.local);
    setModels([]);
  };
  const loadModels = async () => {
    setErr(null);
    try {
      const r = await api<{ items: string[] }>(`${base}/models`, {
        body: { ...(value.id ? { id: value.id } : { provider }), baseUrl: baseUrl || undefined, apiKey: apiKey || undefined },
      });
      setModels(r.items);
      if (!r.items.length) setErr(translate('The service listed no models. Type the model name.'));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const body = {
        name: name.trim(),
        provider,
        baseUrl: baseUrl.trim() || null,
        apiKey: apiKey.trim() || undefined,
        model: model.trim() || null,
        isLocal,
        enabled,
      };
      if (value.id) await api(`${base}/services/${value.id}`, { method: 'PATCH', body });
      else await api(`${base}/services`, { body });
      toast('Saved. Test it to check the key.');
      onSaved();
    } catch (e) {
      setErr(formErrors(e).banner || (e as any).message);
    } finally {
      setSaving(false);
    }
  };
  const compatible = provider === 'compatible';
  return (
    <Sheet visible onClose={onClose} title={isNew ? 'Add an AI service' : (value.name ?? '')}>
      <View style={{ padding: 16, gap: 12 }}>
        <Banner text={err} />
        {isNew ? (
          <Select
            label="Service"
            value={preset || null}
            options={presets.map((x) => ({ value: x.key, label: x.label, sub: x.note }))}
            onChange={(v) => choose(v as string)}
          />
        ) : null}
        {p ? <Txt v="small">{p.note}</Txt> : null}
        {isNew && !preset ? null : (
          <>
            <Field label="Name" value={name} onChangeText={setName} placeholder="For example: DeepSeek" />
            {compatible ? (
              <Field
                label="Service address (base URL)"
                value={baseUrl}
                onChangeText={setBaseUrl}
                autoCapitalize="none"
                keyboardType="url"
                placeholder="https://…"
              />
            ) : null}
            {provider !== 'test' ? (
              <Field
                label="API key"
                value={apiKey}
                onChangeText={setApiKey}
                secure
                autoCapitalize="none"
                optional={!!value.apiKey || (p ? !p.needsKey : compatible)}
                hint={value.apiKey ? tx('Saved ({0}). Leave empty to keep it.', value.apiKey) : 'Paste the key from the service’s website'}
              />
            ) : null}
            {provider !== 'test' ? (
              <View style={{ gap: 8 }}>
                <Field
                  label="Model"
                  value={model}
                  onChangeText={setModel}
                  autoCapitalize="none"
                  optional={!compatible}
                  placeholder="For example: deepseek-flash"
                />
                {compatible ? <Button title="Load the models of this service" icon="list-outline" variant="ghost" small onPress={loadModels} /> : null}
                {models.length ? <Chips options={models.slice(0, 40).map((m) => ({ value: m, label: m }))} value={model} onChange={setModel} /> : null}
              </View>
            ) : null}
            <Section>
              <SwitchRow
                title="Runs on our own server"
                subtitle="Data is sent to it without hiding names. Only switch on for a server you control."
                value={isLocal}
                onChange={setIsLocal}
              />
              <SwitchRow title="Use this service" value={enabled} onChange={setEnabled} last />
            </Section>
            <Button title="Save" loading={saving} onPress={save} />
          </>
        )}
        {value.id ? (
          <View style={{ gap: 8 }}>
            <Button
              title="Test it"
              icon="flash-outline"
              variant="secondary"
              loading={busy === 'test'}
              onPress={() =>
                act(
                  'test',
                  () => api(`${base}/services/${value.id}/test`, { body: {} }),
                  (r) => tx('It works: {0}', r.data.answer),
                )
              }
            />
            {count > 1 && (value.priority ?? 1) > 1 ? (
              <Button
                title="Use this one first"
                icon="arrow-up-outline"
                variant="ghost"
                small
                onPress={() =>
                  act(
                    'prio',
                    () => api(`${base}/services/${value.id}`, { method: 'PATCH', body: { priority: 1 } }).then(onSaved),
                    () => 'Moved to the top',
                  )
                }
              />
            ) : null}
            <Button
              title="Remove this service"
              icon="trash-outline"
              variant="ghost"
              small
              onPress={() =>
                act(
                  'del',
                  () => api(`${base}/services/${value.id}`, { method: 'DELETE' }).then(onSaved),
                  () => 'Removed',
                )
              }
            />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}
