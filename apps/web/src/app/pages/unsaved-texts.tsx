import { getFormatter, getTranslations } from 'next-intl/server';
import { diffText, splitLines } from '@clewwiki/content/diff';

import { DeleteUnsavedButton } from './delete-unsaved-button';
import { CopyBlock } from '@/components/copy-block';
import { DiffView } from '@/components/diff-view';
import { Alert } from '@/components/ui/card';
import type { UnsavedText } from '@/lib/collab/unsaved';
import { formatDateTime } from '@/lib/utils';

/** What was typed on this page and never saved, above the editor that can take it back. */
export async function UnsavedTexts({ pageId, texts }: { pageId: string; texts: UnsavedText[] }) {
  if (texts.length === 0) return null;
  const t = await getTranslations('editor');
  const tr = await getTranslations('reviews');
  const format = await getFormatter();
  return (
    <div className="mb-5 grid gap-3">
      {texts.map((text) => (
        <Alert key={text.id} className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="grid gap-1">
            <p className="font-medium">{t('unsavedTitle', { date: formatDateTime(format, text.typedAt) ?? '' })}</p>
            <p>{t(text.after === null ? 'unsavedUnreadable' : 'unsavedText', { version: text.baseVersion })}</p>
          </div>
          {text.after === null ? null : (
            <details>
              <summary className="cursor-pointer font-medium max-lg:py-2">{t('unsavedShow')}</summary>
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-4">
                <DiffView
                  diff={diffText(text.before, text.after)}
                  newLineCount={splitLines(text.after).length}
                  labels={{
                    caption: t('unsavedShow'),
                    oldLine: tr('diffOldLine'),
                    newLine: tr('diffNewLine'),
                    before: tr('versionShort', { version: text.baseVersion }),
                    after: t('unsavedShow'),
                    added: tr('diffAdded'),
                    removed: tr('diffRemoved'),
                    skipped: (count) => tr('diffSkipped', { count }),
                    identical: tr('diffIdentical'),
                    onlyLineEndings: tr('diffOnlyLineEndings'),
                    coarse: tr('diffCoarse'),
                  }}
                />
                <CopyBlock code={text.after} label={t('unsavedWhole')} wrap className="[&_pre]:max-h-96" />
              </div>
            </details>
          )}
          <div>
            <DeleteUnsavedButton pageId={pageId} textId={text.id} />
          </div>
        </Alert>
      ))}
    </div>
  );
}
