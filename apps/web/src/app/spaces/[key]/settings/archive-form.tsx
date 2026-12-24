'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { setSpaceArchivedAction } from '@/app/spaces/actions';
import type { SpaceFormState } from '@/app/spaces/actions';
import { ConfirmAction } from '@/components/confirm-action';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const initialState: SpaceFormState = {};

/** Archive behind a question; bringing back needs none. */
export function ArchiveSpaceForm({ spaceKey, archived }: { spaceKey: string; archived: boolean }) {
  const t = useTranslations('spaces');
  const [state, action, pending] = useActionState(setSpaceArchivedAction, initialState);
  if (!archived) {
    return (
      <ConfirmAction
        action={setSpaceArchivedAction}
        fields={{ spaceKey, archived: 'true' }}
        label={t('archive')}
        title={t('archiveAsk')}
        description={t('archiveWhat')}
        problem={(result) => (result.error ? t('errorGeneric') : null)}
      />
    );
  }
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="archived" value="false" />
      {state.error ? <Alert tone="error">{t('errorGeneric')}</Alert> : null}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {t('unarchive')}
      </Button>
    </form>
  );
}
