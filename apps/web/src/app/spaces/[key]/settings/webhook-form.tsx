'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { webhookAction } from '@/app/spaces/webhook-actions';
import type { WebhookFormState } from '@/app/spaces/webhook-actions';
import { CopyBlock } from '@/components/copy-block';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import { Outcome } from '@/components/ui/outcome';
import { webhookTopics } from '@/lib/webhooks/events';
import type { WebhookTopic } from '@/lib/webhooks/events';

const initialState: WebhookFormState = {};

/** Where the space's news goes. The address is not shown again: whoever has it can write to the chat. */
export function WebhookForm({
  spaceKey,
  current,
}: {
  spaceKey: string;
  current: { host: string; topics: WebhookTopic[]; enabled: boolean; lastError: string | null } | null;
}) {
  const t = useTranslations('webhook');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(webhookAction, initialState);
  const chosen = current?.topics ?? webhookTopics;

  // Stored without a language; everything else is the number the address answered with.
  const why = (reason: string) => (reason === 'no answer' ? t('noAnswer') : reason);

  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <Outcome at={state === initialState ? null : state} className="grid gap-5">
      {state.error && state.error !== 'url' ? <Alert tone="error">{t(`error_${state.error}`, { detail: why(state.detail ?? '') })}</Alert> : null}
      {state.done ? <Alert tone="success">{t(`done_${state.done}`)}</Alert> : null}
      {state.secret ? (
        <div className="grid gap-2">
          <p className="text-sm">{t('secret')}</p>
          <CopyBlock code={state.secret} label={t('secretLabel')} wrap />
        </div>
      ) : null}
      </Outcome>
      {current && !state.done ? (
        current.lastError ? (
          <Alert tone="error">{t(current.enabled ? 'failing' : 'stopped', { host: current.host, reason: why(current.lastError) })}</Alert>
        ) : (
          <p className="[overflow-wrap:anywhere]">{t('goesTo', { host: current.host })}</p>
        )
      ) : null}

      <Field label={t('url')} htmlFor="webhook-url" hint={t(current ? 'urlKeep' : 'urlHint')} error={state.error === 'url' ? t('error_url') : undefined}>
        <Input
          id="webhook-url"
          name="url"
          type="url"
          required={!current}
          maxLength={2000}
          autoComplete="off"
          placeholder="https://"
        />
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-semibold">{t('topics')}</legend>
        {webhookTopics.map((topic) => (
          <label key={topic} className="flex min-h-6 items-start gap-2">
            <input
              type="checkbox"
              name="topics"
              value={topic}
              defaultChecked={chosen.includes(topic)}
              className="mt-1 size-4 shrink-0"
            />
            <span>{t(`topic_${topic}`)}</span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="do" value="save" variant="outline" disabled={pending}>
          {pending ? tc('loading') : t('save')}
        </Button>
        {current ? (
          <>
            <Button type="submit" name="do" value="test" variant="outline" disabled={pending} formNoValidate>
              {t('sendTest')}
            </Button>
            <Button type="submit" name="do" value="remove" variant="ghost" disabled={pending} formNoValidate>
              {t('remove')}
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}
