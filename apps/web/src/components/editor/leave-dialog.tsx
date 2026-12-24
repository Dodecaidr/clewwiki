'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { EditorDialog } from './editor-dialog';
import { Button } from '@/components/ui/button';

/** The three ways out of a form with unsaved changes. */
export function LeaveDialog({
  href,
  text,
  keeps,
  saveLabel,
  onSave,
  onStay,
}: {
  /** Where the link led; null when nobody is leaving. */
  href: string | null;
  /** What becomes of the text. */
  text: string;
  /** True when it outlives the form. */
  keeps: boolean;
  saveLabel?: string;
  /** Absent when saving is not possible now. */
  onSave?: () => void;
  onStay: () => void;
}) {
  const t = useTranslations('editor');
  const router = useRouter();
  if (href === null) return null;
  return (
    <EditorDialog open onClose={onStay} title={t('leaveTitle')}>
      <p>{text}</p>
      <div className="grid gap-2 pb-6 pt-5">
        {onSave ? (
          <Button
            onClick={() => {
              onStay();
              onSave();
            }}
          >
            {saveLabel ?? t('leaveSave')}
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => router.push(href)}>
          {t(keeps ? 'leaveKeep' : 'leaveDrop')}
        </Button>
        <Button variant="outline" onClick={onStay}>
          {t('leaveStay')}
        </Button>
      </div>
    </EditorDialog>
  );
}
