'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { EditorDialog } from './editor-dialog';
import { Button } from '@/components/ui/button';

/** The ways out of a form with unsaved changes. */
export function LeaveDialog({
  href,
  text,
  keeps,
  together = false,
  saveLabel,
  onSave,
  onDiscard,
  onStay,
}: {
  /** Where the link led; null when nobody is leaving. */
  href: string | null;
  /** What becomes of the text. */
  text: string;
  /** True when it outlives the form. */
  keeps: boolean;
  /** Somebody else goes on writing: the text is theirs to publish as well. */
  together?: boolean;
  saveLabel?: string;
  /** Absent when saving is not possible now. */
  onSave?: () => void;
  onDiscard?: () => void;
  onStay: () => void;
}) {
  const t = useTranslations('editor');
  const router = useRouter();
  if (href === null) return null;
  return (
    <EditorDialog open onClose={onStay} title={t('leaveTitle')}>
      <p>{text}</p>
      <div className="flex flex-wrap gap-2 pt-5 pb-6 max-sm:grid">
        {onSave && !together ? (
          <Button
            onClick={() => {
              onStay();
              onSave();
            }}
          >
            {saveLabel ?? t('leaveSave')}
          </Button>
        ) : null}
        <Button variant={together ? 'primary' : 'outline'} onClick={() => router.push(href)}>
          {t(together ? 'leaveKeepText' : keeps ? 'leaveKeep' : 'leaveDrop')}
        </Button>
        <Button variant="outline" onClick={onStay}>
          {t('leaveStay')}
        </Button>
        {onDiscard && !together ? (
          <div className="mt-2 basis-full border-t border-border pt-3">
            <Button
              variant="ghost"
              className="px-0 text-destructive"
              onClick={() => {
                onStay();
                onDiscard();
              }}
            >
              {t('discardDraft')}
            </Button>
          </div>
        ) : null}
      </div>
    </EditorDialog>
  );
}
