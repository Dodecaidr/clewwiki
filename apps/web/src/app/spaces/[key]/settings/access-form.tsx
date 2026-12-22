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
        <legend className="mb-1 text-sm font-medium">{t('accessEveryoneLegend')}</legend>
        {(['editor', 'viewer', 'none'] as const).map((choice) => (
          <label key={choice} className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="everyone"
              value={choice}
              checked={rule === choice}
              onChange={() => setRule(choice)}
              className="mt-0.5 size-4"
            />
            <span className="grid gap-0.5">
              <span>{t(`accessEveryone_${choice}`)}</span>
              <span className="text-xs text-muted-foreground">{t(`accessEveryoneHint_${choice}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">{t('accessMembersLegend')}</legend>
        <p className="text-xs text-muted-foreground">{t('accessMembersHint')}</p>
        <ul className="grid max-h-96 gap-1 overflow-y-auto rounded-(--radius-base) border border-border p-2">
          {people.map((person) => (
            <li
              key={person.userId}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-(--radius-base) px-2 py-1 text-sm"
            >
              <span className="min-w-40 flex-1 truncate">
                {person.name} <span className="text-xs text-muted-foreground">{person.email}</span>
              </span>
              {person.workspaceRole === 'admin' ? (
                <span className="text-xs text-muted-foreground">{t('accessAdminAlways')}</span>
              ) : (
                <Select
                  name={`member:${person.userId}`}
                  defaultValue={person.workspaceRole === 'viewer' && person.role !== 'none' ? 'viewer' : person.role}
                  aria-label={t('accessRoleOf', { name: person.name })}
                  className="h-8 w-44 text-sm"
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

      <p className="text-xs text-muted-foreground">{t('accessTokensNote')}</p>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('accessSave')}
        </Button>
      </div>
    </form>
  );
}
