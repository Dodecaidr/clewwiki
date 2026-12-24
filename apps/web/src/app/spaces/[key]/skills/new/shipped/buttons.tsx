'use client';

import { useTranslations } from 'next-intl';
import { useActionState } from 'react';

import { addShippedSkillsAction } from '@/app/spaces/skill-actions';
import type { SkillFormState } from '@/app/spaces/skill-actions';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';

function useProblem(): (state: SkillFormState) => string | null {
  const t = useTranslations('skills');
  return (state) => {
    if (!state.error) return null;
    return state.error === 'forbidden' ? t('errorForbidden') : (state.message ?? t('errorGeneric'));
  };
}

export function AddShippedButton({ spaceKey, count }: { spaceKey: string; count: number }) {
  const t = useTranslations('skills');
  const [state, submit, pending] = useActionState(addShippedSkillsAction, {} as SkillFormState);
  const wrong = useProblem()(state);
  return (
    <form action={submit} className="grid justify-items-start gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      {wrong ? <Alert tone="error">{wrong}</Alert> : null}
      <Button type="submit" disabled={pending}>
        {t('shippedAdd', { count })}
      </Button>
    </form>
  );
}

export function ReplaceShippedButton({ spaceKey }: { spaceKey: string }) {
  const t = useTranslations('skills');
  return (
    <ConfirmAction
      action={addShippedSkillsAction}
      fields={{ spaceKey, replace: 'true' }}
      label={t('shippedReplace')}
      title={t('shippedReplaceTitle')}
      description={t('shippedReplaceText')}
      problem={useProblem()}
    />
  );
}
