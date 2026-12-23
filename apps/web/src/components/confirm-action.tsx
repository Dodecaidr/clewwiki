'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useId, useState } from 'react';
import type { ReactNode } from 'react';

import { EditorDialog } from '@/components/editor/editor-dialog';
import { Button } from '@/components/ui/button';

/**
 * A button for something that cannot be taken back by whoever presses it: it
 * says what will happen and asks once. The dialog opens on Cancel, and stays
 * open with the reason when the server refuses.
 */
export function ConfirmAction<State extends object>({
  action,
  fields,
  label,
  accessibleLabel,
  title,
  description,
  confirm,
  variant = 'outline',
  destructive = false,
  problem,
}: {
  action: (state: State, formData: FormData) => Promise<State>;
  fields: Record<string, string>;
  label: string;
  /** Where several buttons on a page say the same. */
  accessibleLabel?: string;
  title: string;
  description: string;
  /** What the button in the dialog says; the same as `label` when left out. */
  confirm?: string;
  variant?: 'primary' | 'outline';
  destructive?: boolean;
  /** What went wrong, or null. */
  problem: (state: State) => ReactNode;
}) {
  const tc = useTranslations('common');
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState(action as (state: Awaited<State>, formData: FormData) => Promise<State>, {} as Awaited<State>);
  const wrong = problem(state);
  return (
    <>
      <Button variant={variant} size="sm" className="max-lg:h-11" aria-label={accessibleLabel} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open ? (
        <EditorDialog
          open
          onClose={() => setOpen(false)}
          title={title}
          footer={
            <>
              <Button variant="outline" size="sm" className="max-lg:h-11" onClick={() => setOpen(false)}>
                {tc('cancel')}
              </Button>
              <Button
                type="submit"
                form={formId}
                variant={destructive ? 'destructive' : 'primary'}
                size="sm"
                className="max-lg:h-11"
                disabled={pending}
              >
                {pending ? tc('loading') : (confirm ?? label)}
              </Button>
            </>
          }
        >
          <form id={formId} action={submit} className="grid gap-3 text-sm">
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <p>{description}</p>
            {wrong ? (
              <div role="alert" className="text-destructive">
                {wrong}
              </div>
            ) : null}
          </form>
        </EditorDialog>
      ) : null}
    </>
  );
}
