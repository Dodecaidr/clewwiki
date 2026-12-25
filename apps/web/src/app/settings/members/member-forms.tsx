'use client';

import { useActionState, useId, useState } from 'react';
import { useTranslations } from 'next-intl';

import {
  changeRoleAction,
  createResetLinkAction,
  setTwoStepRuleAction,
  inviteMemberAction,
  removeMemberAction,
  removeTwoStepAction,
  revokeInvitationAction,
} from './actions';
import type { MembersFormState } from './actions';
import { CopyBlock } from '@/components/copy-block';
import { Alert } from '@/components/ui/card';
import { EditorDialog } from '@/components/editor/editor-dialog';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { DetailsMenu } from '@/components/ui/details-menu';
import { Field, Input, Select } from '@/components/ui/field';
import { fieldErrors } from '@/components/ui/field-errors';
import { menuItem, menuPanel } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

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
  const errors = fieldErrors(state.error, { email: 'email', alreadyMember: 'email', roleGone: 'role' }, (code) => t(`error_${code}`));

  return (
    <div className="grid gap-4">
      {state.inviteLink ? (
        <Alert tone="info">
          <div className="grid gap-2">
            <p className="font-medium">{t('inviteReady', { email: state.invitedEmail ?? '' })}</p>
            <CopyBlock code={state.inviteLink} wrap />
            <p className="text-sm">{t('inviteReadyHint')}</p>
          </div>
        </Alert>
      ) : null}
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}

      <form action={action} className="grid gap-5">
        <Field label={t('email')} htmlFor="invite-email" error={errors.at('email')} hint={t('emailHint')}>
          <Input id="invite-email" name="email" type="email" required maxLength={254} autoComplete="off" />
        </Field>
        <Field label={t('role')} htmlFor="invite-role" error={errors.at('role')}>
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
      <Button type="submit" variant="destructive" size="sm" disabled={pending} aria-label={`${t('revoke')}: ${email}`}>
        {t('revoke')}
      </Button>
      <ErrorLine state={state} />
    </form>
  );
}

/** A new link for somebody already invited. The one sent before stops working. */
export function RenewInvitationButton({ email, role }: { email: string; role: string }) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(inviteMemberAction, initialState);
  const [seen, setSeen] = useState<string | null>(null);
  return (
    <form action={action}>
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="role" value={role} />
      <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`${t('renew')}: ${email}`}>
        {t('renew')}
      </Button>
      <ErrorLine state={state} />
      {state.inviteLink && state.inviteLink !== seen ? (
        <EditorDialog
          open
          onClose={() => setSeen(state.inviteLink ?? null)}
          title={t('renewed')}
          footer={
            <Button variant="outline" size="sm" onClick={() => setSeen(state.inviteLink ?? null)}>
              {tc('close')}
            </Button>
          }
        >
          <div className="grid gap-3 text-sm">
            <p>{t('inviteReady', { email })}</p>
            <CopyBlock code={state.inviteLink} wrap />
            <p className="text-muted-foreground">{t('inviteReadyHint')}</p>
          </div>
        </EditorDialog>
      ) : null}
    </form>
  );
}

export interface MemberProps {
  userId: string;
  name: string;
  /** A built-in role, or the id of a named one. */
  role: string;
  named: NamedRole[];
  canCreateSpaces: boolean;
  canConnectAgents: boolean;
}

/** A person's role. What is allowed on top of it stays as it is; that is in the menu beside. */
export function RoleForm({ userId, name, role, named, canCreateSpaces, canConnectAgents }: MemberProps) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(changeRoleAction, initialState);
  const [picked, setPicked] = useState(role);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      {canCreateSpaces ? <input type="hidden" name="canCreateSpaces" value="on" /> : null}
      {canConnectAgents ? <input type="hidden" name="canConnectAgents" value="on" /> : null}
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {picked === role ? null : (
          <Button type="submit" disabled={pending}>
            {t('saveRole')}
          </Button>
        )}
        <Select
          name="role"
          value={picked}
          onChange={(event) => setPicked(event.target.value)}
          aria-label={`${t('role')}: ${name}`}
          className="w-48"
        >
          <RoleOptions named={named} />
        </Select>
      </div>
      <ErrorLine state={state} />
    </form>
  );
}

type Doing = 'permissions' | 'reset' | 'twoStep' | 'remove';

/** Whether everybody who signs in with a password must have a second step. */
export function TwoStepRuleForm({ required, without }: { required: boolean; without: number }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(setTwoStepRuleAction, initialState);
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <ErrorLine state={state} />
      <input type="hidden" name="required" value={required ? 'off' : 'on'} />
      <p>{required ? t('twoStepRuleOn') : t('twoStepRuleOff')}</p>
      {!required && without > 0 ? <p className="text-sm text-muted-foreground">{t('twoStepRuleWithout', { count: without })}</p> : null}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {required ? t('twoStepRuleTurnOff') : t('twoStepRuleTurnOn')}
      </Button>
    </form>
  );
}

/** What an administrator does to somebody's account, each asked about in a dialog. */
export function MemberMenu({
  self,
  passwords,
  twoStep,
  agents,
  ...member
}: Omit<MemberProps, 'named'> & { self: boolean; passwords: boolean; twoStep: boolean; agents: number }) {
  const t = useTranslations('members');
  const [doing, setDoing] = useState<Doing | null>(null);
  // Only the built-in roles below an administrator leave anything to allow.
  const mayAllow = member.role === 'editor' || member.role === 'viewer';
  const items: Array<[Doing, string, boolean]> = [
    ['permissions', t('permissions'), mayAllow],
    ['reset', t('resetLink'), !self && passwords],
    ['twoStep', t('twoStepRemove'), !self && twoStep],
    ['remove', t('remove'), !self],
  ];
  const shown = items.filter(([, , allowed]) => allowed);
  if (shown.length === 0) return <span aria-hidden className="size-11 max-sm:hidden" />;
  return (
    <>
      <DetailsMenu className="relative shrink-0">
        <summary
          aria-label={t('memberMenu', { name: member.name })}
          title={t('memberMenu', { name: member.name })}
          className="flex size-11 cursor-pointer list-none items-center justify-center hover:bg-secondary"
        >
          <Icon name="more" className="size-5" />
        </summary>
        <div className={cn(menuPanel, 'right-0')}>
          {shown.map(([what, label]) => (
            <button
              key={what}
              type="button"
              className={cn(menuItem, what === 'remove' && 'text-destructive')}
              onClick={(event) => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                setDoing(what);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </DetailsMenu>
      {doing ? <MemberDialog key={doing} doing={doing} agents={agents} onClose={() => setDoing(null)} {...member} /> : null}
    </>
  );
}

const ACTIONS = {
  permissions: changeRoleAction,
  reset: createResetLinkAction,
  twoStep: removeTwoStepAction,
  remove: removeMemberAction,
} as const;

function MemberDialog({
  doing,
  agents,
  onClose,
  userId,
  name,
  role,
  canCreateSpaces,
  canConnectAgents,
}: Omit<MemberProps, 'named'> & { doing: Doing; agents: number; onClose: () => void }) {
  const t = useTranslations('members');
  const tc = useTranslations('common');
  const formId = useId();
  const [state, action, pending] = useActionState(async (previous: MembersFormState, formData: FormData) => {
    const next = await ACTIONS[doing](previous, formData);
    if (!next.error && !next.resetLink) onClose();
    return next;
  }, initialState);
  const done = Boolean(state.resetLink);
  const title = {
    permissions: t('permissionsLegend', { name }),
    reset: t('resetAsk', { name }),
    twoStep: t('twoStepAsk', { name }),
    remove: t('removeAsk', { name }),
  }[doing];
  const confirm = { permissions: t('saveRole'), reset: t('resetCreate'), twoStep: t('twoStepRemoveYes'), remove: t('removeYes') }[doing];
  return (
    <EditorDialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            {done ? tc('close') : t('removeNo')}
          </Button>
          {done ? null : (
            <Button type="submit" form={formId} size="sm" variant={doing === 'remove' ? 'destructive' : 'primary'} disabled={pending}>
              {pending ? tc('loading') : confirm}
            </Button>
          )}
        </>
      }
    >
      <form id={formId} action={action} className="grid gap-3 text-sm">
        <input type="hidden" name="userId" value={userId} />
        {doing === 'permissions' ? (
          <>
            <input type="hidden" name="role" value={role} />
            {role === 'editor' ? (
              <label className="flex min-h-11 items-center gap-3 text-base">
                <input type="checkbox" name="canCreateSpaces" defaultChecked={canCreateSpaces} className="size-4.5" />
                {t('permissionCreateSpaces')}
              </label>
            ) : null}
            <label className="flex min-h-11 items-center gap-3 text-base">
              <input type="checkbox" name="canConnectAgents" defaultChecked={canConnectAgents} className="size-4.5" />
              {t('permissionConnectAgents')}
            </label>
          </>
        ) : null}
        {doing === 'reset' ? (
          <>
            {state.resetLink ? <CopyBlock code={state.resetLink} wrap /> : null}
            <p>{t('resetLinkHint')}</p>
          </>
        ) : null}
        {doing === 'twoStep' ? <p>{t('twoStepRemoveConfirm', { name })}</p> : null}
        {doing === 'remove' ? (
          <>
            <p>{t('removeWhat')}</p>
            {agents > 0 ? <p className="font-semibold">{t('removeAgents', { count: agents })}</p> : null}
          </>
        ) : null}
        <ErrorLine state={state} />
      </form>
    </EditorDialog>
  );
}
