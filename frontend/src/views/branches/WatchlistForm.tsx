import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { WatchItem } from '../../models/types';
import { addDaysISO, todayISO } from '../../utils/dates';
import { Banner, Button, Card, Field, MoreDetails, Screen, Txt, formErrors, useFormState, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';
import { BranchSelect, money } from './common';

/** Mandatory: branch, borrower, amount. Mostly used to set the next action on an uploaded loan. */
export function WatchlistForm({ navigation, route }: any) {
  const item: WatchItem | undefined = route.params?.item;
  const qc = useQueryClient();
  const toast = useToast();
  const [unitId, setUnitId] = useState<string | null>(item?.orgUnitId ?? route.params?.unitId ?? null);
  const [borrower, setBorrower] = useState(item?.borrowerName ?? '');
  const [amount, setAmount] = useState(item ? String(item.amount) : '');
  const [days, setDays] = useState(item?.daysOverdue != null ? String(item.daysOverdue) : '');
  const [action, setAction] = useState(item?.nextAction ?? '');
  const [actionDate, setActionDate] = useState<string | null>(item?.nextActionDate ?? addDaysISO(todayISO(), 7));
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const done = (msg: string) => {
    ['watchlist', 'branch', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    toast(msg);
    navigation.goBack();
  };

  const save = async () => {
    const n = Number(amount.replace(/[, ]/g, ''));
    const fields: Record<string, string> = {};
    if (!unitId) fields.orgUnitId = 'Choose the branch';
    if (borrower.trim().length < 2) fields.borrowerName = 'Write the borrower name';
    if (!(n > 0)) fields.amount = 'Enter the amount in birr';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = {
        borrowerName: borrower.trim(),
        amount: n,
        daysOverdue: days.trim() ? Number(days) : null,
        nextAction: action.trim() || null,
        nextActionDate: action.trim() ? actionDate : null,
      };
      if (item) await api(`/watchlist/${item.id}`, { method: 'PATCH', body });
      else await api('/watchlist', { body: { ...body, orgUnitId: unitId } });
      done(item ? 'Saved' : 'Loan added');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const resolve = async () => {
    setBusy(true);
    try {
      await api(`/watchlist/${item!.id}/resolve`, { body: { resolved: !item!.resolvedAt } });
      done(item!.resolvedAt ? 'Back on the watchlist' : 'Marked as resolved');
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={item ? 'Save' : 'Add loan'} onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      {item ? (
        <Card style={{ gap: 4 }}>
          <Txt v="h3">{item.borrowerName}</Txt>
          <Txt v="muted">
            {money(item.amount)} · {item.unitName}
            {item.daysOverdue != null ? ` · ${item.daysOverdue} days overdue` : ''}
          </Txt>
        </Card>
      ) : (
        <>
          <BranchSelect value={unitId} onChange={bind('orgUnitId', setUnitId)} error={err?.fields.orgUnitId} />
          <Field
            label="Borrower name"
            value={borrower}
            onChangeText={bind('borrowerName', setBorrower)}
            autoCapitalize="words"
            error={err?.fields.borrowerName}
            hint="Name only. Never enter account numbers."
          />
          <Field label="Amount overdue (birr)" value={amount} onChangeText={bind('amount', setAmount)} keyboardType="decimal-pad" error={err?.fields.amount} />
        </>
      )}
      <Field
        label="Next action"
        value={action}
        onChangeText={setAction}
        optional
        multiline
        placeholder="For example: Visit the business with the area manager"
        error={err?.fields.nextAction}
      />
      {action.trim() ? <DateField label="By" value={actionDate} onChange={setActionDate} /> : null}
      <MoreDetails>
        {item ? (
          <>
            <Field
              label="Borrower name"
              value={borrower}
              onChangeText={bind('borrowerName', setBorrower)}
              autoCapitalize="words"
              error={err?.fields.borrowerName}
            />
            <Field
              label="Amount overdue (birr)"
              value={amount}
              onChangeText={bind('amount', setAmount)}
              keyboardType="decimal-pad"
              error={err?.fields.amount}
            />
          </>
        ) : null}
        <Field label="Days overdue" value={days} onChangeText={setDays} optional keyboardType="number-pad" />
      </MoreDetails>
      {item ? (
        <View>
          <Button
            title={item.resolvedAt ? 'Put back on the watchlist' : 'Mark as resolved (repaid or restructured)'}
            variant="ghost"
            onPress={resolve}
            disabled={busy}
          />
        </View>
      ) : null}
    </Screen>
  );
}
