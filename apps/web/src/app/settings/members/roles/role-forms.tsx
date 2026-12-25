'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import { createRoleAction, deleteRoleAction, updateRoleAction } from './actions';
import type { RoleFormState } from './actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { fieldErrors } from '@/components/ui/field-errors';

const initialState: RoleFormState = {};

export interface RoleValues {
  id: string;
  name: string;
  base: 'editor' | 'viewer';
  canComment: boolean;
  canDelete: boolean;
  canCreateSpaces: boolean;
  canConnectAgents: boolean;
}

type Permission = 'canComment' | 'canDelete' | 'canCreateSpaces' | 'canConnectAgents';

/** Only the permissions that change something for the base are offered. */
const OFFERED: Record<RoleValues['base'], Permission[]> = {
  viewer: ['canComment', 'canConnectAgents'],
  editor: ['canDelete', 'canCreateSpaces', 'canConnectAgents'],
};

function Permissions({ base, values }: { base: RoleValues['base']; values?: RoleValues }) {
  const t = useTranslations('members');
  return (
    <fieldset className="grid gap-1 text-sm">
      <legend className="mb-1 font-medium">{t('rolePermissions')}</legend>
      <p className="text-sm text-muted-foreground">{t(`roleBaseHint_${base}`)}</p>
      {OFFERED[base].map((name) => (
        <label key={`${base}-${name}`} className="flex min-h-8 items-center gap-2 max-lg:min-h-11">
          <input type="checkbox" name={name} defaultChecked={values ? values[name] : name === 'canDelete'} className="size-4 shrink-0" />
          {t(`permission_${name}`)}
        </label>
      ))}
    </fieldset>
  );
}

function useErrors(state: RoleFormState) {
  const t = useTranslations('members');
  return fieldErrors(state.error, { roleName: 'name', roleTaken: 'name', roleReplacement: 'replacement' }, (code) => t(`error_${code}`));
}

export function CreateRoleForm() {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(createRoleAction, initialState);
  const errors = useErrors(state);
  const [base, setBase] = useState<RoleValues['base']>('viewer');
  // Kept in state: the browser clears an uncontrolled form after an action, and
  // a name that was refused should still be there to correct.
  const [name, setName] = useState('');
  const [cleared, setCleared] = useState<number | undefined>(undefined);
  if (state.savedAt !== cleared) {
    setCleared(state.savedAt);
    setName('');
  }
  return (
    <form action={action} className="grid gap-4">
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('roleName')} htmlFor="role-name" error={errors.at('name')}>
          <Input
            id="role-name"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={40}
            autoComplete="off"
          />
        </Field>
        <Field label={t('roleBase')} htmlFor="role-base">
          <Select id="role-base" name="base" value={base} onChange={(event) => setBase(event.target.value as typeof base)}>
            <option value="viewer">{t('role_viewer')}</option>
            <option value="editor">{t('role_editor')}</option>
          </Select>
        </Field>
      </div>
      <Permissions base={base} />
      <div>
        <Button type="submit" disabled={pending}>
          {t('roleCreate')}
        </Button>
      </div>
    </form>
  );
}

export function EditRoleForm({ role }: { role: RoleValues }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(updateRoleAction, initialState);
  const errors = useErrors(state);
  const [name, setName] = useState(role.name);
  return (
    <form action={action} className="grid gap-4">
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}
      {state.savedAt ? <Alert tone="success">{t('roleSaved')}</Alert> : null}
      <input type="hidden" name="roleId" value={role.id} />
      <Field label={t('roleName')} htmlFor={`role-name-${role.id}`} error={errors.at('name')}>
        <Input
          id={`role-name-${role.id}`}
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={40}
          autoComplete="off"
        />
      </Field>
      <Permissions
        // Remounted when what is stored changes, so the boxes show it.
        key={[role.canComment, role.canDelete, role.canCreateSpaces, role.canConnectAgents].join()}
        base={role.base}
        values={role}
      />
      <div>
        <Button type="submit" disabled={pending}>
          {t('saveRole')}
        </Button>
      </div>
    </form>
  );
}

/** Asks who gets what instead before it deletes; the server refuses without an answer when one is needed. */
export function DeleteRoleForm({ role, others }: { role: RoleValues; others: Array<{ id: string; name: string }> }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(deleteRoleAction, initialState);
  const errors = useErrors(state);
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setArmed(true)} aria-label={`${t('roleDelete')} — ${role.name}`}>
          {t('roleDelete')}
        </Button>
      </div>
    );
  }
  return (
    <form action={action} className="grid gap-3">
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}
      <input type="hidden" name="roleId" value={role.id} />
      <Field label={t('roleReplacement')} htmlFor={`role-replacement-${role.id}`} error={errors.at('replacement')}>
        <Select id={`role-replacement-${role.id}`} name="replacement" defaultValue={role.base}>
          <option value="viewer">{t('role_viewer')}</option>
          <option value="editor">{t('role_editor')}</option>
          {others.map((other) => (
            <option key={other.id} value={other.id}>
              {other.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('roleDeleteYes')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setArmed(false)}>
          {t('removeNo')}
        </Button>
      </div>
    </form>
  );
}
