'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { closeMenu } from '@/components/confirm-action';
import { EditorDialog } from '@/components/editor/editor-dialog';
import { Button } from '@/components/ui/button';

/**
 * One question with a yes and a no, for what is done by a request rather than a
 * server action; it stays open with the reason when nothing came of it.
 */
export function Ask({
  label,
  accessibleLabel,
  title,
  description,
  confirm,
  destructive = false,
  triggerClass,
  onConfirm,
}: {
  label: string;
  /** Where several buttons on a page say the same. */
  accessibleLabel?: string;
  title: string;
  description: string;
  confirm: string;
  destructive?: boolean;
  /** For a trigger that is an entry of a menu rather than a button. */
  triggerClass?: string;
  /** Null when it worked, otherwise what to say. */
  onConfirm: () => Promise<string | null>;
}) {
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ask = () => {
    setProblem(null);
    setOpen(true);
  };
  return (
    <>
      {triggerClass ? (
        <button
          type="button"
          className={triggerClass}
          onClick={(event) => {
            closeMenu(event.currentTarget);
            ask();
          }}
        >
          {label}
        </button>
      ) : (
        <Button variant={destructive ? 'destructive' : 'outline'} size="sm" aria-label={accessibleLabel} onClick={ask}>
          {label}
        </Button>
      )}
      {open ? (
        <EditorDialog
          open
          onClose={() => setOpen(false)}
          title={title}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                {tc('cancel')}
              </Button>
              <Button
                size="sm"
                variant={destructive ? 'destructive' : 'primary'}
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void onConfirm().then((wrong) => {
                    setBusy(false);
                    setProblem(wrong);
                    if (wrong === null) setOpen(false);
                  });
                }}
              >
                {busy ? tc('loading') : confirm}
              </Button>
            </>
          }
        >
          <div className="grid gap-3 text-sm">
            <p>{description}</p>
            {problem ? (
              <p role="alert" className="text-destructive">
                {problem}
              </p>
            ) : null}
          </div>
        </EditorDialog>
      ) : null}
    </>
  );
}
