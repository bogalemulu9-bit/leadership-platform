import { ASSET_CONDITION_LABELS, ASSET_CONDITIONS, ASSET_STATUS_LABELS, type AssetCondition, type AssetEventKind, type AssetStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, dateTimeText, todayISO } from '../../utils/dates';
import { DateField } from '../../components/DateTime';
import { pickAndUpload } from '../approvals/ApprovalScreens';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  MoreDetails,
  Row,
  Screen,
  Section,
  Select,
  Sheet,
  SwitchRow,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Summary {
  id: string;
  tag: string;
  name: string;
  category: string;
  office: string;
  holderName: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  nextServiceOn: string | null;
  serviceDue: boolean;
}
interface Register {
  items: Summary[];
  counts: { total: number; inUse: number; underRepair: number; notWorking: number; serviceDue: number } | null;
  units: { id: string; name: string; depth: number }[];
  unit: { id: string; name: string } | null;
  canAdd: boolean;
}
interface Detail extends Summary {
  categoryId: string;
  orgUnitId: string;
  holderId: string | null;
  serialNo: string | null;
  model: string | null;
  purchaseDate: string | null;
  purchaseCost: number | null;
  warrantyUntil: string | null;
  underWarranty: boolean;
  notes: string | null;
  history: {
    id: string;
    kind: AssetEventKind;
    body: string | null;
    cost: number | null;
    details: any;
    by: string | null;
    at: string;
    approvalId: string | null;
    approvalStatus: string | null;
  }[];
  can: { manage: boolean; report: boolean; repaired: boolean };
}

const birr = (n: number) => `${Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(n)} ETB`;
const toNumber = (s: string) => (s.trim() ? Number(s.replace(/[^\d.]/g, '')) : null);
const STATUS_TONE: Record<AssetStatus, 'good' | 'accent' | 'bad' | 'neutral'> = {
  in_use: 'good',
  in_store: 'neutral',
  under_repair: 'accent',
  disposed: 'neutral',
  lost: 'bad',
};
const refresh = (qc: ReturnType<typeof useQueryClient>) =>
  ['assets', 'today', 'approvals', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

type Filter = 'all' | 'due' | 'repair' | 'broken';

/** The register of an office and those under it, or what I hold. */
export function AssetsScreen({ navigation }: any) {
  const t = useTheme();
  const toast = useToast();
  const [box, setBox] = useState<'office' | 'mine'>('office');
  const [unitId, setUnitId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({
    box,
    ...(unitId ? { unitId } : {}),
    ...(filter === 'due' ? { due: 'true' } : {}),
    ...(filter === 'repair' ? { status: 'under_repair' } : {}),
    ...(search.trim().length >= 2 ? { q: search.trim() } : {}),
  });
  const q = useQuery({ queryKey: ['assets', 'list', qs.toString()], queryFn: () => api<{ data: Register }>(`/assets?${qs}`).then((r) => r.data) });
  const d = q.data;
  const items = (d?.items ?? []).filter((i) => filter !== 'broken' || i.condition === 'broken');
  const c = d?.counts;
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        d?.canAdd && box === 'office' ? (
          <Button title="Add an asset" icon="add" onPress={() => navigation.navigate('AssetForm', { unitId: d.unit?.id })} />
        ) : undefined
      }
    >
      <Chips
        options={[
          { value: 'office', label: translate('Office register') },
          { value: 'mine', label: translate('My items') },
        ]}
        value={box}
        onChange={setBox}
      />
      {box === 'office' && (d?.units.length ?? 0) > 1 ? (
        <Select
          label="Office"
          value={d!.unit?.id ?? null}
          options={d!.units.map((u) => ({ value: u.id, label: `${'  '.repeat(Math.max(0, u.depth - 1))}${u.name}` }))}
          onChange={setUnitId}
        />
      ) : null}
      {box === 'office' ? (
        <>
          <Field label="" value={search} onChangeText={setSearch} placeholder="Search name, number or serial" />
          <Chips
            options={[
              { value: 'all', label: c ? tx('All ({0})', String(c.total)) : translate('All') },
              { value: 'due', label: tx('Service due ({0})', String(c?.serviceDue ?? 0)) },
              { value: 'broken', label: tx('Not working ({0})', String(c?.notWorking ?? 0)) },
              { value: 'repair', label: tx('Under repair ({0})', String(c?.underRepair ?? 0)) },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
          />
        </>
      ) : null}
      <Section>
        {items.map((a, i) => (
          <Row
            key={a.id}
            icon={a.condition === 'broken' ? 'warning-outline' : 'cube-outline'}
            iconColor={a.condition === 'broken' ? t.c.danger : undefined}
            title={a.name}
            subtitle={[
              a.tag,
              translate(a.category),
              box === 'office' ? (a.holderName ?? a.office) : a.office,
              a.serviceDue ? tx('service {0}', dateText(a.nextServiceOn!, { month: 'short' })) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            right={
              a.status !== 'in_use' ? (
                <Badge text={translate(ASSET_STATUS_LABELS[a.status])} tone={STATUS_TONE[a.status]} />
              ) : a.serviceDue ? (
                <Badge text={translate('Service due')} tone="accent" />
              ) : undefined
            }
            chevron
            last={i === items.length - 1}
            onPress={() => navigation.navigate('AssetDetail', { id: a.id })}
          />
        ))}
      </Section>
      {!items.length && !q.isLoading ? (
        <EmptyState
          icon="cube-outline"
          title={box === 'mine' ? 'Nothing given to you' : 'No assets here'}
          body={
            box === 'mine'
              ? 'Equipment given to you, like a laptop or a phone, comes here.'
              : 'Add the equipment of this office: computers, generators, vehicles, furniture.'
          }
        />
      ) : null}
      {box === 'office' && d?.unit && items.length ? (
        <Button
          title="Download as Excel"
          variant="ghost"
          icon="download-outline"
          onPress={() =>
            openFetchedUrl(async () => (await api<{ data: { url: string } }>('/assets/export-link', { body: { unitId: d.unit!.id } })).data.url).catch((e) =>
              toast(e.message),
            )
          }
        />
      ) : null}
    </Screen>
  );
}

/** A new asset (or its details): name and category are required; the rest is under More details. */
export function AssetForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing: Detail | undefined = route.params?.asset;
  const cats = useQuery({
    queryKey: ['assets', 'categories'],
    queryFn: () => api<{ items: { id: string; name: string; serviceMonths: number | null }[] }>('/assets/categories').then((r) => r.items),
  });
  const people = useQuery({
    queryKey: ['assets', 'people'],
    enabled: !editing,
    queryFn: () => api<{ items: { id: string; name: string; office: string }[] }>('/assets/people').then((r) => r.items),
  });
  const [name, setName] = useState(editing?.name ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(editing?.categoryId ?? null);
  const [tag, setTag] = useState(editing?.tag ?? '');
  const [holderId, setHolderId] = useState<string | null>(null);
  const [serialNo, setSerial] = useState(editing?.serialNo ?? '');
  const [model, setModel] = useState(editing?.model ?? '');
  const [purchaseDate, setPurchaseDate] = useState<string | null>(editing?.purchaseDate ?? null);
  const [cost, setCost] = useState(editing?.purchaseCost ? String(editing.purchaseCost) : '');
  const [warranty, setWarranty] = useState<string | null>(editing?.warrantyUntil ?? null);
  const [nextService, setNextService] = useState<string | null>(editing?.nextServiceOn ?? null);
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const cat = cats.data?.find((c) => c.id === categoryId);
  const submit = async () => {
    if (name.trim().length < 2) return setErr({ banner: '', fields: { name: 'Give it a name' } });
    if (!categoryId) return setErr({ banner: '', fields: { categoryId: 'Choose a category' } });
    setBusy(true);
    const body: Record<string, unknown> = {
      name: name.trim(),
      categoryId,
      tag: tag.trim() || null,
      serialNo: serialNo.trim() || null,
      model: model.trim() || null,
      purchaseDate,
      purchaseCost: toNumber(cost),
      warrantyUntil: warranty,
      notes: notes.trim() || null,
      ...(nextService ? { nextServiceOn: nextService } : {}),
    };
    try {
      if (editing) {
        await api(`/assets/${editing.id}`, { method: 'PATCH', body });
        refresh(qc);
        toast('Saved');
        navigation.goBack();
      } else {
        const r = await api<{ data: { id: string; tag: string } }>('/assets', {
          body: { ...body, ...(route.params?.unitId ? { unitId: route.params.unitId } : {}), holderId },
        });
        refresh(qc);
        toast(tx('Added as {0}', r.data.tag));
        navigation.replace('AssetDetail', { id: r.data.id });
      }
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Add the asset'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Name" value={name} onChangeText={bind('name', setName)} error={err?.fields.name} placeholder="For example: Standby generator 20 kVA" />
      <Select
        label="Category"
        value={categoryId}
        options={(cats.data ?? []).map((c) => ({
          value: c.id,
          label: translate(c.name),
          sub: c.serviceMonths ? tx('service every {0} months', String(c.serviceMonths)) : undefined,
        }))}
        onChange={bind('categoryId', setCategoryId)}
        error={err?.fields.categoryId}
      />
      {!editing ? (
        <Select
          label="Given to"
          value={holderId}
          options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.office }))}
          onChange={setHolderId}
          optional
          placeholder="Nobody (office equipment)"
        />
      ) : null}
      <MoreDetails label="Number, serial, purchase, warranty and service" defaultOpen={!!editing}>
        <Field label="Asset number" value={tag} onChangeText={bind('tag', setTag)} error={err?.fields.tag} optional placeholder="Given for you when empty" />
        <Field label="Serial number" value={serialNo} onChangeText={setSerial} optional />
        <Field label="Model" value={model} onChangeText={setModel} optional />
        <DateField label="Bought on" value={purchaseDate} onChange={setPurchaseDate} optional />
        <Field label="Cost (ETB)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" optional />
        <DateField label="Warranty until" value={warranty} onChange={setWarranty} optional />
        <DateField label="Next service" value={nextService} onChange={setNextService} optional />
        {cat?.serviceMonths && !nextService ? <Txt v="small">{tx('Left empty: {0} months after it was bought', String(cat.serviceMonths))}</Txt> : null}
        <Field label="Notes" value={notes} onChangeText={setNotes} optional multiline />
      </MoreDetails>
    </Screen>
  );
}

const EVENT_TEXT: Record<AssetEventKind, string> = {
  created: 'Added to the register',
  edited: 'Details changed',
  moved: 'Moved',
  assigned: 'Given to a person',
  returned: 'Returned',
  condition: 'Condition changed',
  service: 'Serviced',
  fault: 'Problem reported',
  repair_approved: 'Repair approved',
  repair_rejected: 'Repair rejected',
  repaired: 'Repaired',
  disposed: 'Disposed',
  note: 'Note',
};
const EVENT_ICON: Record<AssetEventKind, string> = {
  created: 'add-circle-outline',
  edited: 'create-outline',
  moved: 'swap-horizontal-outline',
  assigned: 'person-add-outline',
  returned: 'return-down-back-outline',
  condition: 'pulse-outline',
  service: 'construct-outline',
  fault: 'warning-outline',
  repair_approved: 'checkmark-circle-outline',
  repair_rejected: 'close-circle-outline',
  repaired: 'checkmark-done-outline',
  disposed: 'trash-outline',
  note: 'chatbubble-outline',
};

function eventLine(e: Detail['history'][number]) {
  const d = e.details ?? {};
  const what =
    e.kind === 'moved'
      ? tx('Moved from {0} to {1}', d.from ?? '—', d.to ?? '—')
      : e.kind === 'assigned'
        ? tx('Given to {0}', d.to ?? '')
        : e.kind === 'returned'
          ? tx('Returned by {0}', d.from ?? '')
          : e.kind === 'condition'
            ? tx('Condition: {0}', translate(ASSET_CONDITION_LABELS[d.to as AssetCondition] ?? d.to))
            : e.kind === 'note' && d.to
              ? tx('Status: {0}', translate(ASSET_STATUS_LABELS[d.to as AssetStatus] ?? d.to))
              : translate(EVENT_TEXT[e.kind]);
  return what;
}

type SheetKind = 'move' | 'assign' | 'service' | 'fault' | 'repaired' | 'condition' | 'status' | 'note' | null;

export function AssetDetail({ route, navigation }: any) {
  const id: string = route.params.id;
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['assets', 'one', id], queryFn: () => api<{ data: Detail }>(`/assets/${id}`).then((r) => r.data) });
  const units = useQuery({ queryKey: ['assets', 'list', 'units'], queryFn: () => api<{ data: Register }>('/assets?box=office').then((r) => r.data.units) });
  const people = useQuery({
    queryKey: ['assets', 'people'],
    queryFn: () => api<{ items: { id: string; name: string; office: string }[] }>('/assets/people').then((r) => r.items),
  });
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const [on, setOn] = useState<string | null>(todayISO());
  const [notWorking, setNotWorking] = useState(false);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const open = (s: SheetKind) => {
    setError(null);
    setNote('');
    setCost('');
    setPick(s === 'condition' ? d.condition : s === 'status' ? d.status : null);
    setOn(todayISO());
    setNotWorking(d.condition === 'broken');
    setFiles([]);
    setSheet(s);
  };
  const run = async (fn: () => Promise<any>, msg: string) => {
    setError(null);
    setBusy(true);
    try {
      const r = await fn();
      refresh(qc);
      toast(r?.data?.approvalId ? translate('Sent for approval') : translate(msg));
      setSheet(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const action = (body: object, msg: string) => run(() => api(`/assets/${id}/actions`, { body }), msg);
  const titles: Record<NonNullable<SheetKind>, string> = {
    move: 'Move to another office',
    assign: 'Give to a person',
    service: 'Service done',
    fault: 'Report a problem',
    repaired: 'Mark as repaired',
    condition: 'Change the condition',
    status: 'Change the status',
    note: 'Add a note',
  };
  const facts = [
    [translate('Category'), translate(d.category)],
    [translate('Office'), d.office],
    [translate('Held by'), d.holderName ?? translate('Nobody (office equipment)')],
    [translate('Condition'), translate(ASSET_CONDITION_LABELS[d.condition])],
    d.serialNo ? [translate('Serial number'), d.serialNo] : null,
    d.model ? [translate('Model'), d.model] : null,
    d.purchaseDate || d.purchaseCost
      ? [translate('Bought'), [d.purchaseDate ? dateText(d.purchaseDate) : null, d.purchaseCost ? birr(d.purchaseCost) : null].filter(Boolean).join(' · ')]
      : null,
    d.warrantyUntil ? [translate('Warranty until'), dateText(d.warrantyUntil)] : null,
    d.nextServiceOn ? [translate('Next service'), dateText(d.nextServiceOn)] : null,
  ].filter(Boolean) as [string, string][];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={d.can.report ? <Button title="Report a problem" icon="warning-outline" variant="secondary" onPress={() => open('fault')} /> : undefined}
    >
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Txt v="title" style={{ flex: 1 }}>
            {d.name}
          </Txt>
          <Badge text={translate(ASSET_STATUS_LABELS[d.status])} tone={STATUS_TONE[d.status]} />
        </View>
        <Txt v="muted">{d.tag}</Txt>
        {d.serviceDue ? <Badge text={tx('Service due {0}', dateText(d.nextServiceOn!, { month: 'short' }))} tone="accent" /> : null}
        {d.underWarranty ? <Badge text={translate('Under warranty')} tone="good" /> : null}
      </Card>
      <Section>
        {facts.map(([k, v], i) => (
          <Row key={k} title={v} subtitle={k} last={i === facts.length - 1} />
        ))}
      </Section>
      {d.notes ? <Txt v="small">{d.notes}</Txt> : null}

      {d.can.manage ? (
        <Section title="Actions">
          <Row icon="person-add-outline" title={d.holderId ? 'Give to someone else or take back' : 'Give to a person'} chevron onPress={() => open('assign')} />
          {(units.data?.length ?? 0) > 1 ? <Row icon="swap-horizontal-outline" title="Move to another office" chevron onPress={() => open('move')} /> : null}
          <Row icon="construct-outline" title="Service done" chevron onPress={() => open('service')} />
          {d.can.repaired ? <Row icon="checkmark-done-outline" title="Mark as repaired" chevron onPress={() => open('repaired')} /> : null}
          <Row icon="pulse-outline" title="Change the condition" chevron onPress={() => open('condition')} />
          <Row icon="archive-outline" title="Change the status" subtitle="In store, disposed, lost or stolen" chevron onPress={() => open('status')} />
          <Row icon="create-outline" title="Change the details" chevron onPress={() => navigation.navigate('AssetForm', { asset: d })} />
          <Row icon="chatbubble-outline" title="Add a note" chevron last onPress={() => open('note')} />
        </Section>
      ) : null}

      <Section title="History">
        {d.history.map((e, i) => (
          <Row
            key={e.id}
            icon={EVENT_ICON[e.kind] as any}
            iconColor={e.kind === 'fault' || e.kind === 'repair_rejected' ? t.c.danger : undefined}
            title={eventLine(e)}
            subtitle={[e.body, e.cost ? birr(e.cost) : null, e.by, dateTimeText(e.at)].filter(Boolean).join(' · ')}
            chevron={!!e.approvalId}
            last={i === d.history.length - 1}
            onPress={e.approvalId ? () => navigation.navigate('ApprovalDetail', { id: e.approvalId }) : undefined}
          />
        ))}
      </Section>

      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet ? translate(titles[sheet]) : ''}>
        <View style={{ padding: 16, gap: 10 }}>
          <Banner text={error} />
          {sheet === 'fault' ? (
            <>
              <Field label="What is wrong?" value={note} onChangeText={setNote} multiline placeholder="For example: Does not start" />
              <Field
                label="Estimated repair cost (ETB)"
                value={cost}
                onChangeText={setCost}
                keyboardType="decimal-pad"
                optional
                hint="With a cost it goes for approval as a Repair request."
              />
              <SwitchRow title="It is not working" value={notWorking} onChange={setNotWorking} />
              {files.map((f) => (
                <Row
                  key={f.id}
                  icon="image-outline"
                  title={f.name}
                  subtitle={translate('Tap to remove')}
                  onPress={() => setFiles(files.filter((x) => x.id !== f.id))}
                />
              ))}
              <Button
                title="Attach a photo or quotation"
                small
                variant="ghost"
                icon="attach"
                onPress={() =>
                  pickAndUpload()
                    .then((f) => f && setFiles((x) => [...x, f]))
                    .catch((e) => toast(e.message))
                }
              />
              <Button
                title="Report"
                loading={busy}
                disabled={note.trim().length < 3}
                onPress={() =>
                  run(
                    () => api(`/assets/${id}/fault`, { body: { problem: note.trim(), cost: toNumber(cost), notWorking, fileIds: files.map((f) => f.id) } }),
                    'Problem reported',
                  )
                }
              />
            </>
          ) : null}
          {sheet === 'assign' ? (
            <>
              <Select
                label="Person"
                value={pick}
                options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.office }))}
                onChange={setPick}
              />
              <Button title="Give to them" loading={busy} disabled={!pick} onPress={() => action({ action: 'assign', holderId: pick }, 'Given')} />
              {d.holderId ? (
                <Button title="Take back (office equipment)" variant="secondary" onPress={() => action({ action: 'assign', holderId: null }, 'Returned')} />
              ) : null}
            </>
          ) : null}
          {sheet === 'move' ? (
            <>
              <Select
                label="Office"
                value={pick}
                options={(units.data ?? []).filter((u) => u.id !== d.orgUnitId).map((u) => ({ value: u.id, label: u.name }))}
                onChange={setPick}
              />
              <Field label="Note" value={note} onChangeText={setNote} optional />
              <Button title="Move" loading={busy} disabled={!pick} onPress={() => action({ action: 'move', unitId: pick, note: note || null }, 'Moved')} />
            </>
          ) : null}
          {sheet === 'service' || sheet === 'repaired' ? (
            <>
              {sheet === 'service' ? <DateField label="Date" value={on} onChange={setOn} /> : null}
              <Field label="Cost (ETB)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" optional />
              <Field label={sheet === 'service' ? 'What was done' : 'What was repaired'} value={note} onChangeText={setNote} optional multiline />
              <Button
                title="Save"
                loading={busy}
                onPress={() =>
                  action(
                    sheet === 'service'
                      ? { action: 'service', ...(on ? { on } : {}), cost: toNumber(cost), note: note || null }
                      : { action: 'repaired', cost: toNumber(cost), note: note || null },
                    'Saved',
                  )
                }
              />
            </>
          ) : null}
          {sheet === 'condition' ? (
            <>
              <Chips options={ASSET_CONDITIONS.map((c) => ({ value: c, label: translate(ASSET_CONDITION_LABELS[c]) }))} value={pick ?? ''} onChange={setPick} />
              <Field label="Note" value={note} onChangeText={setNote} optional />
              <Button
                title="Save"
                loading={busy}
                disabled={!pick}
                onPress={() => action({ action: 'condition', condition: pick, note: note || null }, 'Saved')}
              />
            </>
          ) : null}
          {sheet === 'status' ? (
            <>
              <Chips
                options={(['in_use', 'in_store', 'disposed', 'lost'] as AssetStatus[]).map((s) => ({ value: s, label: translate(ASSET_STATUS_LABELS[s]) }))}
                value={pick ?? ''}
                onChange={setPick}
              />
              <Field label="Reason" value={note} onChangeText={setNote} optional={pick !== 'disposed' && pick !== 'lost'} />
              <Button
                title="Save"
                variant={pick === 'disposed' || pick === 'lost' ? 'danger' : 'primary'}
                loading={busy}
                disabled={!pick || ((pick === 'disposed' || pick === 'lost') && note.trim().length < 3)}
                onPress={() => action({ action: 'status', status: pick, note: note || null }, 'Saved')}
              />
            </>
          ) : null}
          {sheet === 'note' ? (
            <>
              <Field label="Note" value={note} onChangeText={setNote} multiline />
              <Button title="Add" loading={busy} disabled={note.trim().length < 2} onPress={() => action({ action: 'note', note: note.trim() }, 'Added')} />
            </>
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}
