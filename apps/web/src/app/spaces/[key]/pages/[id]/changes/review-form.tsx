'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { MentionTextarea } from '@/components/mentions/mention-textarea';
import { reviewPageAction } from '@/app/spaces/review-actions';
import type { ReviewFormState } from '@/app/spaces/review-actions';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field } from '@/components/ui/field';

const initialState: ReviewFormState = {};

/** Errors the form has its own sentence for; anything else shows the server's message. */
const KNOWN_ERRORS = ['stale_base', 'nothing_pending', 'no_baseline', 'note_required', 'has_subpages', 'conflict'] as const;

/**
 * Accept or revert, with one optional note for both.
 *
 * Two submit buttons in one form rather than two forms: the note belongs to the
 * decision whichever it is, and the button pressed is the decision. The version
 * the reviewer is looking at travels with the form, so a page that changed
 * while they were reading is refused instead of decided blind.
 */
export function ReviewForm({
  pageId,
  version,
  canRevert,
  canDecline,
  baselineVersion,
}: {
  pageId: string;
  version: number;
  canRevert: boolean;
  /** An agent made the page, and this person may delete. */
  canDecline: boolean;
  baselineVersion: number;
}) {
  const t = useTranslations('reviews');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(reviewPageAction, initialState);

  const known = KNOWN_ERRORS.find((code) => code === state.error);
  const errorText = !state.error
    ? null
    : known && known !== 'conflict'
      ? t(`error.${known}`)
      : (state.message ?? t('error.generic'));

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="pageId" value={pageId} />
      <input type="hidden" name="version" value={version} />
      {errorText ? <Alert tone="error">{errorText}</Alert> : null}
      <Field label={t(canDecline ? 'noteLabelDecline' : 'noteLabel')} htmlFor="review-note" hint={t(canDecline ? 'noteHintDecline' : 'noteHint')}>
        <MentionTextarea
          id="review-note"
          name="note"
          rows={2}
          maxLength={2000}
          className="field w-full px-3 py-2.5 text-base"
          defaultValue=""
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" name="decision" value="accept" disabled={pending}>
          {pending ? tc('loading') : t('accept')}
        </Button>
        {canRevert ? (
          <Button type="submit" name="decision" value="revert" variant="outline" disabled={pending}>
            {t('revertTo', { version: baselineVersion })}
          </Button>
        ) : null}
        {canDecline ? (
          <Button type="submit" name="decision" value="decline" variant="destructive" disabled={pending}>
            {t('decline')}
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {canRevert ? t('decisionHint', { version: baselineVersion }) : t(canDecline ? 'decisionHintDecline' : 'decisionHintCreated')}
      </p>
    </form>
  );
}
