'use client';

import { useTranslations } from 'next-intl';

import { EditorDialog } from './editor-dialog';
import { keys } from './keys';
import { Button } from '@/components/ui/button';

const GROUPS = [
  { id: 'text', rows: { bold: 'Mod+B', italic: 'Mod+I', strike: 'Mod+Shift+S', code: 'Mod+E', link: 'Mod+K', heading: '##', list: '-', task: '[]' } },
  { id: 'blocks', rows: { insert: '/', page: '[[', person: '@', up: 'Alt+Up', down: 'Alt+Down', copy: 'Mod+Shift+D' } },
  { id: 'page', rows: { publish: 'Mod+S', undo: 'Mod+Z', redo: 'Mod+Shift+Z', find: 'Mod+F', tools: 'Alt+F10', back: 'Esc', help: 'Mod+/' } },
] as const;

/** The keys of the editor, as they are called on this person's keyboard. */
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('editor');
  return (
    <EditorDialog
      open
      size="lg"
      onClose={onClose}
      title={t('keysTitle')}
      footer={
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('close')}
        </Button>
      }
    >
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
        {GROUPS.map((group) => (
          <section key={group.id}>
            <h3 className="mb-2 text-sm font-semibold">{t(`keysGroup_${group.id}`)}</h3>
            <dl>
              {Object.entries(group.rows).map(([id, combination]) => (
                <div key={id} className="flex justify-between gap-3 border-t border-border py-2">
                  <dt>{t(`keys_${id}` as 'keys_bold')}</dt>
                  <dd className="font-mono text-sm whitespace-nowrap">{keys(combination)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </EditorDialog>
  );
}
