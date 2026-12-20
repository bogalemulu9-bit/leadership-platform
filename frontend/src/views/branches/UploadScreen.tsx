import React, { useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate, todayISO } from '../../utils/dates';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Row, Screen, Section, Segmented, Txt, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';

type Kind = 'kpi' | 'watchlist';
interface Info {
  fields: { key: string; label: string; header: string; required?: boolean }[];
  recent: {
    id: string;
    fileName: string;
    periodDate: string;
    status: string;
    rowCount: number;
    errorCount: number;
    createdAt: string;
    uploadedByName: string;
  }[];
}
interface Preview {
  id: string;
  fileName: string;
  periodDate: string;
  rowCount: number;
  errorCount: number;
  okCount: number;
  columns: { key: string; header: string }[];
  ignoredColumns: string[];
  errors: { row: number; field?: string; message: string }[];
}

/** Weekly file: download the template, choose the filled file, check the preview, then import. */
export function UploadScreen({ route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const modules = me?.modules ?? [];
  const [kind, setKind] = useState<Kind>(route.params?.kind ?? (modules.includes('dashboard') ? 'kpi' : 'watchlist'));
  const [period, setPeriod] = useState<string | null>(todayISO());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const info = useQuery({ queryKey: ['uploads', kind], queryFn: () => api<{ data: Info }>(`/uploads?kind=${kind}`).then((r) => r.data) });

  const template = () =>
    openFetchedUrl(async () => (await api<{ data: { url: string } }>('/uploads/template-link', { body: { kind } })).data.url).catch((e) => toast(e.message));

  const choose = async () => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', '*/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setBusy(true);
    try {
      const form = new FormData();
      form.append('kind', kind);
      if (period) form.append('periodDate', period);
      if (a.file) form.append('file', a.file, a.name);
      else form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' } as any);
      const r = await api<{ data: Preview }>('/uploads/preview', { form });
      setPreview(r.data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const doImport = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await api<{ data: { rows: number; skipped: number; resolved: number } }>(`/uploads/${preview.id}/import`, { body: {} });
      toast(`Imported ${r.data.rows} rows${r.data.resolved ? ` · ${r.data.resolved} loans no longer overdue` : ''}`);
      setPreview(null);
      ['uploads', 'dashboard', 'branch', 'watchlist', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    if (preview) await api(`/uploads/${preview.id}/discard`, { body: {} }).catch(() => null);
    setPreview(null);
  };

  const kinds = [
    ...(modules.includes('dashboard') ? [{ value: 'kpi' as Kind, label: 'Branch KPIs' }] : []),
    ...(modules.includes('watchlist') ? [{ value: 'watchlist' as Kind, label: 'Overdue loans' }] : []),
  ];

  if (preview) {
    return (
      <Screen
        footer={
          <View style={{ gap: 8 }}>
            <Button
              title={`Import ${preview.okCount} correct row${preview.okCount === 1 ? '' : 's'}`}
              icon="checkmark"
              onPress={doImport}
              loading={busy}
              disabled={!preview.okCount}
            />
            <Button title="Cancel" variant="ghost" onPress={discard} />
          </View>
        }
      >
        <Banner text={error} />
        <Card style={{ gap: 8 }}>
          <Txt v="h3">{preview.fileName}</Txt>
          <Txt v="muted">For the week of {friendlyDate(preview.periodDate)}</Txt>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Badge text={`${preview.okCount} ready`} tone="good" />
            {preview.errorCount ? <Badge text={`${preview.errorCount} with errors (skipped)`} tone="bad" /> : null}
          </View>
        </Card>
        {preview.errors.length ? (
          <Section title="Rows with errors">
            {preview.errors.slice(0, 50).map((e, i) => (
              <Row
                key={i}
                icon="alert-circle-outline"
                iconColor={t.c.danger}
                title={e.message}
                subtitle={`Row ${e.row}`}
                last={i === Math.min(49, preview.errors.length - 1)}
              />
            ))}
          </Section>
        ) : null}
        <Section title="Columns found">
          {preview.columns.map((c, i) => (
            <Row
              key={c.key}
              icon="checkmark-circle"
              iconColor={t.c.success}
              title={c.header}
              last={i === preview.columns.length - 1 && !preview.ignoredColumns.length}
            />
          ))}
          {preview.ignoredColumns.length ? <Row icon="remove-circle-outline" title="Not used" subtitle={preview.ignoredColumns.join(', ')} last /> : null}
        </Section>
        <Txt v="small">
          Fix the rows with errors in the file and upload it again, or import the correct rows now. Uploading the same week again replaces its figures.
        </Txt>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Choose the filled file" icon="document-attach-outline" onPress={choose} loading={busy} />}>
      <Banner text={error} />
      {kinds.length > 1 ? <Segmented value={kind} onChange={(k) => setKind(k)} options={kinds} /> : null}
      {kind === 'kpi' ? <DateField label="Week of" value={period} onChange={setPeriod} /> : null}
      <Card style={{ gap: 10 }}>
        <Txt v="h3">1. Get the template</Txt>
        <Txt v="muted">
          {kind === 'kpi'
            ? 'One row per branch, already listed for your area. Fill plan and actual.'
            : 'One row per overdue loan. Borrower name only: never account numbers.'}
        </Txt>
        <Button title="Download Excel template" icon="download-outline" variant="secondary" onPress={template} />
        <Txt v="h3">2. Upload it</Txt>
        <Txt v="muted">Excel (.xlsx) or .csv. You will see a check of every row before anything is saved.</Txt>
      </Card>
      <Section title="Columns the app reads">
        {(info.data?.fields ?? []).map((f, i, all) => (
          <Row
            key={f.key}
            icon={f.required ? 'ellipse' : 'ellipse-outline'}
            title={f.header}
            subtitle={f.required ? 'Required' : 'Optional'}
            last={i === all.length - 1}
          />
        ))}
      </Section>
      {info.data?.recent.length ? (
        <Section title="Recent uploads">
          {info.data.recent.map((r, i) => (
            <Row
              key={r.id}
              icon={r.status === 'imported' ? 'checkmark-done-outline' : 'time-outline'}
              title={r.fileName}
              subtitle={`${friendlyDate(r.periodDate)} · ${r.rowCount} rows${r.errorCount ? `, ${r.errorCount} skipped` : ''} · ${r.uploadedByName}${r.status === 'imported' ? '' : ' · not imported'}`}
              last={i === info.data!.recent.length - 1}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
