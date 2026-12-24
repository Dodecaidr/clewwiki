'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import { saveSpaceAccessAction } from '@/app/spaces/actions';
import type { SpaceFormState } from '@/app/spaces/actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';

const initialState: SpaceFormState = {};

export interface AccessPerson {
  userId: string;
  name: string;
  email: string;
  workspaceRole: 'admin' | 'editor' | 'viewer';
  /** What they were given here, or `none` when they are not listed. */
  role: 'admin' | 'editor' | 'viewer' | 'none';
}

/**
 * Who can see this space and what they may do in it.
 *
 * One rule for everybody and a list of exceptions to it. Administrators of the
 * workspace have no choice next to their name, because they run every space
 * whatever this form says; a reader of the workspace is offered no more than
 * reading, for the same reason.
 */
export function SpaceAccessForm({
  spaceKey,
  everyone,
  people,
}: {
  spaceKey: string;
  everyone: 'editor' | 'viewer' | 'none';
  people: AccessPerson[];
}) {
  const t = useTranslations('spaces');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(saveSpaceAccessAction, initialState);
  const [rule, setRule] = useState(everyone);

  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="spaceKey" value={spaceKey} />

      {state.saved ? <Alert tone="success">{t('accessSaved')}</Alert> : null}
      {state.error === 'forbidden' ? <Alert tone="error">{t('accessAdminOnly')}</Alert> : null}
      {state.error && state.error !== 'forbidden' ? (
        <Alert tone="error">{state.message ?? t('accessError')}</Alert>
      ) : null}

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-semibold">{t('accessEveryoneLegend')}</legend>
        <div className="options">
        {(['editor', 'viewer', 'none'] as const).map((choice) => (
          <label key={choice} className="option">
            <input
              type="radio"
              name="everyone"
              value={choice}
              checked={rule === choice}
              onChange={() => setRule(choice)}
              className="mt-1 size-4 shrink-0"
            />
            <span className="grid gap-0.5">
              <span className="option-name">{t(`accessEveryone_${choice}`)}</span>
              <span className="text-sm text-muted-foreground">{t(`accessEveryoneHint_${choice}`)}</span>
            </span>
          </label>
        ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-semibold">{t('accessMembersLegend')}</legend>
        <p className="text-sm text-muted-foreground">{t('accessMembersHint')}</p>
        <ul className="rows border-y border-border [&>li:first-child]:pt-3.5">
          {people.map((person) => (
            <li
              key={person.userId}
              className="row !flex-row flex-wrap items-center justify-between"
            >
              <span className="min-w-40 flex-1">
                <span className="row-title block">{person.name}</span>
                <span className="block break-all text-sm text-muted-foreground">{person.email}</span>
              </span>
              {person.workspaceRole === 'admin' ? (
                <span className="text-sm text-muted-foreground">{t('accessAdminAlways')}</span>
              ) : (
                <Select
                  name={`member:${person.userId}`}
                  defaultValue={person.workspaceRole === 'viewer' && person.role !== 'none' ? 'viewer' : person.role}
                  aria-label={t('accessRoleOf', { name: person.name })}
                  className="w-52 max-sm:w-full"
                >
                  <option value="none">{t(`accessLikeEveryone_${person.workspaceRole === 'viewer' && rule === 'editor' ? 'viewer' : rule}`)}</option>
                  <option value="viewer">{t('spaceRole_viewer')}</option>
                  {person.workspaceRole === 'viewer' ? null : (
                    <>
                      <option value="editor">{t('spaceRole_editor')}</option>
                      <option value="admin">{t('spaceRole_admin')}</option>
                    </>
                  )}
                </Select>
              )}
            </li>
          ))}
        </ul>
      </fieldset>

      <p className="text-sm text-muted-foreground">{t('accessTokensNote')}</p>

      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? tc('loading') : t('accessSave')}
        </Button>
      </div>
    </form>
  );
}
