import { ORG_TYPE_LABELS, type OrgType } from '@blp/shared';
import React from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Bank } from '../../models/types';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, EmptyState, Screen, Txt } from '../../components/index';

export function BanksScreen({ navigation }: any) {
  const t = useTheme();
  const q = useQuery({ queryKey: ['banks'], queryFn: () => api<{ items: Bank[] }>('/platform/banks').then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Add organisation" icon="add" onPress={() => navigation.navigate('BankForm')} />}
    >
      {q.data?.length ? (
        q.data.map((b) => (
          <Card key={b.id} onPress={() => navigation.navigate('BankDetail', { id: b.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: b.primaryColor, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: b.accentColor }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt v="h3">{b.name}</Txt>
              <Txt v="muted">
                {ORG_TYPE_LABELS[(b.orgType ?? 'bank') as OrgType]} · {b.shortName} · {b.userCount ?? 0} users · {b.unitCount ?? 0} units
              </Txt>
            </View>
            {b.status === 'suspended' ? <Badge text="Suspended" tone="bad" /> : null}
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="business-outline"
          title="No organisations yet"
          body="Add the first bank or office. You will get a temporary password for its admin."
        />
      )}
    </Screen>
  );
}
