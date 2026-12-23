'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import {
  changeRoleAction,
  createResetLinkAction,
  inviteMemberAction,
  removeMemberAction,
  removeTwoStepAction,
  revokeInvitationAction,
} from './actions';
import type { MembersFormState } from './actions';
import { CopyBlock } from '@/components/copy-block';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';

const initialState: MembersFormState = {};

function ErrorLine({ state }: { state: MembersFormState }) {
  const t = useTranslations('members');
  return state.error ? <Alert tone="error">{t(`error_${state.error}`)}</Alert> : null;
}

/** The roles somebody can be given: the built-in three, then the ones the organization named. */
export interface NamedRole {
  id: string;
  name: string;
}

export function RoleOptions({ named }: { named: NamedRole[] }) {
  const t = useTranslations('members');
  return (
    <>
      <option value="viewer">{t('role_viewer')}</option>
      <option value="editor">{t('role_editor')}</option>
      <option value="admin">{t('role_admin')}</option>
      {named.length > 0 ? (
        <optgroup label={t('rolesTitle')}>
          {named.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}

export function InviteForm({ named }: { named: NamedRole[] }) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(inviteMemberAction, initialState);

  return (
    <div className="grid gap-4">
      {state.inviteLink ? (
        <Alert tone="info">
          <div className="grid gap-2">
            <p className="font-medium">{t('inviteReady', { email: state.invitedEmail ?? '' })}</p>
            <CopyBlock code={state.inviteLink} wrap />
            <p className="text-xs">{t('inviteReadyHint')}</p>
          </div>
        </Alert>
      ) : null}
      <ErrorLine state={state} />

      <p className="text-xs text-muted-foreground">{t('rolesHint')}</p>
      <form action={action} className="grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Field label={t('email')} htmlFor="invite-email">
          <Input id="invite-email" name="email" type="email" required maxLength={254} autoComplete="off" />
        </Field>
        <Field label={t('role')} htmlFor="invite-role">
          <Select id="invite-role" name="role" defaultValue="editor">
            <RoleOptions named={named} />
          </Select>
        </Field>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tc('loading') : t('invite')}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function RevokeInvitationButton({ invitationId, email }: { invitationId: string; email: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(revokeInvitationAction, initialState);
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="invitationId" value={invitationId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`${t('revoke')} — ${email}`}>
        {t('revoke')}
      </Button>
      <ErrorLine state={state} />
    </form>
  );
}

export interface RoleFormProps {
  userId: string;
  name: string;
  /** A built-in role, or the id of a named one. */
  role: string;
  named: NamedRole[];
  canCreateSpaces: boolean;
  canConnectAgents: boolean;
}

/**
 * A person's role and the two things that can be allowed on top of it. The
 * boxes follow the role being picked: an administrator may do both whatever they
 * say, a reader creates nothing, and a named role has its own answer to both.
 */
export function RoleForm({ userId, name, role, named, canCreateSpaces, canConnectAgents }: RoleFormProps) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(changeRoleAction, initialState);
  const [picked, setPicked] = useState(role);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex items-center gap-2">
        <Select
          name="role"
          value={picked}
          onChange={(event) => setPicked(event.target.value)}
          aria-label={`${t('role')} — ${name}`}
          className="h-8 w-44 text-sm"
        >
          <RoleOptions named={named} />
        </Select>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {t('saveRole')}
        </Button>
      </div>
      {picked !== 'editor' && picked !== 'viewer' ? null : (
        <fieldset className="grid gap-1 text-xs">
          <legend className="sr-only">{t('permissionsLegend', { name })}</legend>
          {picked === 'editor' ? (
            <label className="flex min-h-6 items-center gap-2">
              <input type="checkbox" name="canCreateSpaces" defaultChecked={canCreateSpaces} className="size-4" />
              {t('permissionCreateSpaces')}
            </label>
          ) : null}
          <label className="flex min-h-6 items-center gap-2">
            <input type="checkbox" name="canConnectAgents" defaultChecked={canConnectAgents} className="size-4" />
            {t('permissionConnectAgents')}
          </label>
        </fieldset>
      )}
      <ErrorLine state={state} />
    </form>
  );
}

/** For somebody who lost their password: a link, shown once, that lets them choose a new one. */
export function ResetLinkButton({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(createResetLinkAction, initialState);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`${t('resetLink')} — ${name}`}>
          {t('resetLink')}
        </Button>
      </div>
      {state.resetLink ? (
        <div className="grid max-w-md gap-1">
          <CopyBlock code={state.resetLink} wrap />
          <p className="text-xs text-muted-foreground">{t('resetLinkHint')}</p>
        </div>
      ) : null}
      <ErrorLine state={state} />
    </form>
  );
}

/** Two clicks: from then on the password alone opens the account. */
export function RemoveTwoStepButton({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(removeTwoStepAction, initialState);
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setArmed(true)} aria-label={`${t('twoStepRemove')} — ${name}`}>
        {t('twoStepRemove')}
      </Button>
    );
  }
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="userId" value={userId} />
      <p className="max-w-56 text-xs text-muted-foreground">{t('twoStepRemoveConfirm', { name })}</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('twoStepRemoveYes')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setArmed(false)}>
          {t('removeNo')}
        </Button>
      </div>
      <ErrorLine state={state} />
    </form>
  );
}

/** Two clicks, on purpose: removing a member deletes their account. */
export function RemoveMemberButton({ userId, name, agents }: { userId: string; name: string; agents: number }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(removeMemberAction, initialState);
  const [armed, setArmed] = useState(false);

  if (!armed) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setArmed(true)} aria-label={`${t('remove')} — ${name}`}>
        {t('remove')}
      </Button>
    );
  }
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="userId" value={userId} />
      <p className="max-w-56 text-xs text-muted-foreground">{t('removeConfirm', { name })}</p>
      {agents > 0 ? <p className="max-w-56 text-xs font-medium">{t('removeAgents', { count: agents })}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('removeYes')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setArmed(false)}>
          {t('removeNo')}
        </Button>
      </div>
      <ErrorLine state={state} />
    </form>
  );
}
