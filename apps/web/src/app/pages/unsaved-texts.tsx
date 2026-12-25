import { getFormatter, getTranslations } from 'next-intl/server';
import { diffText, splitLines } from '@clewwiki/content/diff';

import { DeleteUnsavedButton } from './delete-unsaved-button';
import { ReturnTextButton } from './return-text';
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
  const all = (
    <div className="grid gap-3">
      {texts.map((text) => (
        <Alert key={text.id}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="grid gap-1">
            <p className="font-medium">{t(text.discarded ? 'discardedTitle' : 'unsavedTitle', { date: formatDateTime(format, text.typedAt) ?? '' })}</p>
            {text.fields.title ? <p>{t('unsavedNewTitle', { title: text.fields.title })}</p> : null}
            {text.fields.segment ? <p>{t('unsavedNewAddress', { segment: text.fields.segment })}</p> : null}
            {text.fields.parentId === undefined ? null : <p>{t('unsavedNewSection')}</p>}
            {text.fields.kind ? <p>{t(text.fields.kind === 'human' ? 'unsavedForPeople' : 'unsavedForAgents')}</p> : null}
            {text.fields.summary === undefined ? null : text.fields.summary === '' ? <p>{t('unsavedNoSummary')}</p> : <p>{t('unsavedNewSummary', { summary: text.fields.summary })}</p>}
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
          <div className="flex flex-wrap items-center gap-2">
            {text.after === null ? null : <ReturnTextButton text={{ id: text.id, before: text.before, after: text.after, fields: text.fields }} />}
            <DeleteUnsavedButton pageId={pageId} textId={text.id} />
          </div>
          </div>
        </Alert>
      ))}
    </div>
  );
  if (texts.length === 1) return all;
  return (
    <details className="border-2 border-foreground">
      <summary className="cursor-pointer px-4 py-3 font-semibold">{t('unsavedMany', { count: texts.length })}</summary>
      <div className="px-4 pb-4">{all}</div>
    </details>
  );
}
