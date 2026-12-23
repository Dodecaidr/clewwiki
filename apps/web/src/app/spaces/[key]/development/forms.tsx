'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import {
  createReleaseAction,
  createStreamAction,
  decideReleaseAction,
  ensureDocsPageAction,
  shipReleaseAction,
  syncStreamsAction,
  updateReleaseAction,
  updateStreamAction,
} from './actions';
import type { DevelopmentFormState } from './actions';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/field';

const initial: DevelopmentFormState = {};

function Feedback({ state }: { state: DevelopmentFormState }) {
  const t = useTranslations('development');
  if (state.error) {
    return (
      <Alert tone="error">
        {state.message ?? t('errorGeneric')}
        {state.details && state.details.length > 0 ? ` ${state.details.join(', ')}` : ''}
      </Alert>
    );
  }
  if (state.message && state.message !== 'saved') return <Alert tone="info">{state.message}</Alert>;
  if (state.message === 'saved') return <Alert tone="info">{t('saved')}</Alert>;
  return null;
}

export function SyncButton({ spaceKey }: { spaceKey: string }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(syncStreamsAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {pending ? t('syncing') : t('sync')}
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function NewStreamForm({ spaceKey, releases }: { spaceKey: string; releases: Array<{ id: string; name: string }> }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(createStreamAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('streamTitle')} htmlFor="stream-title">
          <Input id="stream-title" name="title" required maxLength={120} />
        </Field>
        <Field label={t('branch')} htmlFor="stream-branch" hint={t('branchHint')}>
          <Input id="stream-branch" name="branch" maxLength={200} placeholder="feature/APP-42-login" />
        </Field>
        <Field label={t('release')} htmlFor="stream-release">
          <Select id="stream-release" name="releaseId" defaultValue="">
            <option value="">{t('noRelease')}</option>
            {releases.map((release) => (
              <option key={release.id} value={release.id}>
                {release.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t('goal')} htmlFor="stream-goal" hint={t('goalHint')}>
        <textarea
          id="stream-goal"
          name="goal"
          rows={3}
          maxLength={20000}
          className="w-full rounded-(--radius-base) border border-input bg-background px-3 py-2 text-sm"
        />
      </Field>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {t('createStream')}
        </Button>
      </div>
    </form>
  );
}

export function NewReleaseForm({ spaceKey }: { spaceKey: string }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(createReleaseAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('releaseName')} htmlFor="release-name">
          <Input id="release-name" name="name" required maxLength={40} placeholder="2.4.0" />
        </Field>
        <Field label={t('dueOn')} htmlFor="release-due">
          <Input id="release-due" name="dueOn" type="date" />
        </Field>
        <Button type="submit" size="sm" disabled={pending}>
          {t('createRelease')}
        </Button>
      </div>
    </form>
  );
}

type ReleaseOption = { id: string; name: string };

const TEXTAREA = 'w-full rounded-(--radius-base) border border-input bg-background px-3 py-2 text-sm';

/** Every stream is in: one press. */
export function ShipReleaseForm({ spaceKey, releaseId, primary }: { spaceKey: string; releaseId: string; primary: boolean }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(shipReleaseAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={releaseId} />
      <Feedback state={state} />
      <div>
        <Button type="submit" variant={primary ? 'primary' : 'outline'} size="sm" disabled={pending}>
          {t('ship')}
        </Button>
      </div>
    </form>
  );
}

/** Some are not: which, why, and where they go. */
export function ShipWithoutForm({
  spaceKey,
  releaseId,
  missing,
  releases,
}: {
  spaceKey: string;
  releaseId: string;
  missing: string[];
  releases: ReleaseOption[];
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(shipReleaseAction, initial);
  return (
    <form action={action} className="grid gap-3 text-sm">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={releaseId} />
      <input type="hidden" name="force" value="yes" />
      <Feedback state={state} />
      <div className="grid gap-1">
        <p>{t('shipWithoutIntro')}</p>
        <ul className="list-disc pl-5 text-muted-foreground">
          {missing.map((title) => (
            <li key={title} className="break-words">
              {title}
            </li>
          ))}
        </ul>
      </div>
      <Field label={t('reason')} htmlFor="ship-reason">
        <Input id="ship-reason" name="reason" required maxLength={500} />
      </Field>
      <Field label={t('carryTo')} htmlFor="ship-carry">
        <Select id="ship-carry" name="carryTo" defaultValue="">
          <option value="">{t('noRelease')}</option>
          {releases.map((release) => (
            <option key={release.id} value={release.id}>
              {release.name}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('shipWithout', { count: missing.length })}
        </Button>
      </div>
    </form>
  );
}

export function EditReleaseForm({ spaceKey, release }: { spaceKey: string; release: { id: string; name: string; dueOn: string | null } }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateReleaseAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={release.id} />
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('releaseName')} htmlFor="edit-release-name">
          <Input id="edit-release-name" name="name" defaultValue={release.name} required maxLength={40} />
        </Field>
        <Field label={t('dueOn')} htmlFor="edit-release-due">
          <Input id="edit-release-due" name="dueOn" type="date" defaultValue={release.dueOn ?? ''} />
        </Field>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

/** Cancel, restore, or put back to planned. The last one says why. */
export function DecideReleaseForm({
  spaceKey,
  releaseId,
  decision,
}: {
  spaceKey: string;
  releaseId: string;
  decision: 'reopen' | 'cancel' | 'restore';
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(decideReleaseAction, initial);
  return (
    <form action={action} className="grid gap-3 text-sm">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={releaseId} />
      <input type="hidden" name="decision" value={decision} />
      <Feedback state={state} />
      <p className="text-muted-foreground">{t(`${decision}Intro`)}</p>
      {decision === 'reopen' ? (
        <Field label={t('reason')} htmlFor="reopen-reason">
          <Input id="reopen-reason" name="reason" required maxLength={500} />
        </Field>
      ) : null}
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t(decision)}
        </Button>
      </div>
    </form>
  );
}

/** The notes, with a draft one press away. The draft only fills the field: saving it is a person's step. */
export function ReleaseNotesForm({
  spaceKey,
  releaseId,
  notes,
  draft,
}: {
  spaceKey: string;
  releaseId: string;
  notes: string;
  draft: { text: string; missing: number };
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateReleaseAction, initial);
  const [value, setValue] = useState(notes);
  const [drafted, setDrafted] = useState(false);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={releaseId} />
      <Feedback state={state} />
      <Field label={t('notesText')} htmlFor="release-notes" hint={t('notesHint')}>
        <textarea
          id="release-notes"
          name="notes"
          rows={10}
          maxLength={20000}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className={TEXTAREA}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('save')}
        </Button>
        {draft.missing > 0 && !drafted ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              // What is in the field may be newer than what was saved.
              setValue((typed) => (typed.trim() === notes.trim() ? draft.text : `${typed.trim()}\n\n${draft.text.slice(notes.trim().length).trim()}`));
              setDrafted(true);
            }}
          >
            {notes.trim() === '' ? t('composeDraft') : t('appendDraft', { count: draft.missing })}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Puts one of the space's streams into this release. */
export function AddStreamForm({
  spaceKey,
  releaseId,
  streams,
}: {
  spaceKey: string;
  releaseId: string;
  streams: Array<{ id: string; title: string; merged: boolean }>;
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateStreamAction, initial);
  const groups = [
    { label: t('merged'), streams: streams.filter((stream) => stream.merged) },
    { label: t('notMerged'), streams: streams.filter((stream) => !stream.merged) },
  ].filter((group) => group.streams.length > 0);
  if (groups.length === 0) return null;
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="releaseId" value={releaseId} />
      {state.error ? <Feedback state={state} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Select name="streamId" required defaultValue="" aria-label={t('addStream')} className="h-9 min-w-0 flex-1 sm:max-w-sm">
          <option value="" disabled>
            {t('chooseStream')}
          </option>
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.streams.map((stream) => (
                <option key={stream.id} value={stream.id}>
                  {stream.title}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('addStream')}
        </Button>
      </div>
    </form>
  );
}

export function RemoveFromReleaseForm({ spaceKey, streamId }: { spaceKey: string; streamId: string }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateStreamAction, initial);
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="streamId" value={streamId} />
      <input type="hidden" name="releaseId" value="" />
      {state.error ? <Feedback state={state} /> : null}
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {t('removeFromRelease')}
      </Button>
    </form>
  );
}

export function StreamEditForm({
  spaceKey,
  stream,
  releases,
}: {
  spaceKey: string;
  stream: { id: string; title: string; ref: string | null; state: string; goal: string; issueKeys: string[]; releaseId: string | null };
  releases: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateStreamAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="streamId" value={stream.id} />
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('streamTitle')} htmlFor="edit-title">
          <Input id="edit-title" name="title" defaultValue={stream.title} required maxLength={120} />
        </Field>
        <Field label={t('branch')} htmlFor="edit-branch">
          <Input id="edit-branch" name="branch" defaultValue={stream.ref ?? ''} maxLength={200} />
        </Field>
        <Field label={t('state')} htmlFor="edit-state">
          <Select id="edit-state" name="state" defaultValue={stream.state}>
            {(['planned', 'active', 'review', 'merged', 'paused', 'dropped'] as const).map((value) => (
              <option key={value} value={value}>
                {t(`state_${value}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('release')} htmlFor="edit-release">
          <Select id="edit-release" name="releaseId" defaultValue={stream.releaseId ?? ''}>
            <option value="">{t('noRelease')}</option>
            {releases.map((release) => (
              <option key={release.id} value={release.id}>
                {release.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t('issueKeys')} htmlFor="edit-keys" hint={t('issueKeysHint')}>
        <Input id="edit-keys" name="issueKeys" defaultValue={stream.issueKeys.join(', ')} />
      </Field>
      <Field label={t('goal')} htmlFor="edit-goal" hint={t('goalHint')}>
        <textarea
          id="edit-goal"
          name="goal"
          rows={5}
          maxLength={20000}
          defaultValue={stream.goal}
          className="w-full rounded-(--radius-base) border border-input bg-background px-3 py-2 text-sm"
        />
      </Field>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

/** Files a stream under a release straight from the overview. */
export function QuickReleaseForm({
  spaceKey,
  streamId,
  releases,
}: {
  spaceKey: string;
  streamId: string;
  releases: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(updateStreamAction, initial);
  if (releases.length === 0) return null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1.5">
      {state.error ? <Feedback state={state} /> : null}
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="streamId" value={streamId} />
      <Select name="releaseId" defaultValue="" required aria-label={t('release')} className="h-7 w-auto min-w-0 py-0 text-xs">
        <option value="" disabled>
          {t('chooseRelease')}
        </option>
        {releases.map((release) => (
          <option key={release.id} value={release.id}>
            {release.name}
          </option>
        ))}
      </Select>
      <Button type="submit" variant="outline" size="sm" disabled={pending} className="whitespace-nowrap">
        {t('fileUnder')}
      </Button>
    </form>
  );
}

export function DocsPageButton({ spaceKey, streamId }: { spaceKey: string; streamId: string }) {
  const t = useTranslations('development');
  const [state, action, pending] = useActionState(ensureDocsPageAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="spaceKey" value={spaceKey} />
      <input type="hidden" name="streamId" value={streamId} />
      <Feedback state={state} />
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('createDocs')}
        </Button>
      </div>
    </form>
  );
}
