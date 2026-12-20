import React from 'react';
import { RefreshControl, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Button, Card, EmptyState, Screen, Txt, useToast } from '../../components/index';

export function RequestsScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['label-requests'], queryFn: () => api<{ items: any[] }>('/platform/label-requests').then((r) => r.items) });
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => api(`/platform/label-requests/${id}/decide`, { body: { approve } }),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['label-requests'] });
      toast(v.approve ? 'Approved' : 'Rejected');
    },
    onError: (e: any) => toast(e.message),
  });
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {q.data?.length ? (
        q.data.map((r) => (
          <Card key={r.id}>
            <Txt v="small">{r.bankName}</Txt>
            <Txt v="h3">
              {r.roleKey.replace(/_/g, ' ')} → “{r.label}”
            </Txt>
            {r.reason ? <Txt v="muted">{r.reason}</Txt> : null}
            <Txt v="small">Asked by {r.requestedByName}</Txt>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <View style={{ flex: 1 }}>
                <Button title="Reject" variant="secondary" small onPress={() => decide.mutate({ id: r.id, approve: false })} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Approve" small onPress={() => decide.mutate({ id: r.id, approve: true })} />
              </View>
            </View>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState icon="checkmark-done-outline" title="No requests" body="Role name change requests from Bank Admins appear here." />
      )}
    </Screen>
  );
}
