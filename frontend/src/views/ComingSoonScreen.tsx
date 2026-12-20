import React from 'react';
import { Screen, EmptyState } from '../components/index';
import type { IconName } from '../components/index';

/** Placeholder for modules that arrive in a later phase. */
export function ComingSoon({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <Screen>
      <EmptyState icon={icon} title={title} body={body} />
    </Screen>
  );
}
