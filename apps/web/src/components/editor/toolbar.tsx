'use client';

import { EDITOR_CALLOUTS } from '@clewwiki/content/callouts';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { ReactNode } from 'react';

import type { BlockItemActions } from './block-items';
import { CODE_LANGUAGES, insertTable, removeCallout, setCallout, setColumnAlign } from './commands';
import type { ColumnAlign } from './commands';
import { Icon } from '@/components/icons';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

/**
 * The formatting toolbar. Every control has a visible or accessible name and,
 * where there is one, its keyboard shortcut in the tooltip; toggles report
 * their state with `aria-pressed`. Controls that only make sense in a table or
 * a code block appear when the cursor is in one.
 */

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = IS_MAC ? '⌘' : 'Ctrl';
const ALT = IS_MAC ? '⌥' : 'Alt';

const tool = 'inline-flex h-10 cursor-pointer items-center gap-1 px-1.5 hover:bg-secondary max-sm:h-11';

function ToolButton({
  label,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      disabled={disabled}
      // Keep the editor's selection: a toolbar click must act on it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        tool,
        'min-w-9 justify-center disabled:pointer-events-none disabled:opacity-40 max-sm:min-w-11',
        pressed && 'bg-secondary shadow-[inset_0_-3px_0_var(--color-foreground)]',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Menu({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DetailsMenu
      className={cn('relative', className)}
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className={cn(tool, 'list-none')} onMouseDown={(event) => event.preventDefault()}>
        {label}
        <Icon name="down" />
      </summary>
      {open ? (
        <div className={cn(menuPanel, 'left-0 max-sm:left-auto max-sm:right-0')}>{children(() => setOpen(false))}</div>
      ) : null}
    </DetailsMenu>
  );
}

function MenuItem({
  onClick,
  shortcut,
  pressed,
  className,
  children,
}: {
  onClick: () => void;
  shortcut?: string;
  pressed?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(menuItem, pressed && 'font-semibold', className)}
    >
      {children}
      {shortcut ? <span className="ml-auto pl-3 text-sm font-normal text-muted-foreground max-sm:hidden">{shortcut}</span> : null}
    </button>
  );
}

const TABLE_PICKER_SIZE = 8;

function TablePicker({ onPick }: { onPick: (rows: number, columns: number) => void }) {
  const t = useTranslations('editor');
  const [hover, setHover] = useState({ rows: 3, columns: 3 });
  return (
    <div className="grid gap-2 p-3">
      <div
        role="group"
        aria-label={t('tableSize')}
        className="grid gap-0.5"
        onKeyDown={(event) => {
          const [down = 0, right = 0] = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[event.key] ?? [0, 0];
          if (down === 0 && right === 0) return;
          event.preventDefault();
          const within = (value: number) => Math.min(TABLE_PICKER_SIZE, Math.max(1, value));
          const cell = (within(hover.rows + down) - 1) * TABLE_PICKER_SIZE + within(hover.columns + right) - 1;
          event.currentTarget.querySelectorAll('button')[cell]?.focus();
        }}
        style={{ gridTemplateColumns: `repeat(${TABLE_PICKER_SIZE}, 1.5rem)` }}
      >
        {Array.from({ length: TABLE_PICKER_SIZE * TABLE_PICKER_SIZE }, (_, index) => {
          const rows = Math.floor(index / TABLE_PICKER_SIZE) + 1;
          const columns = (index % TABLE_PICKER_SIZE) + 1;
          const active = rows <= hover.rows && columns <= hover.columns;
          return (
            <button
              key={index}
              type="button"
              // One stop of the Tab key; the arrows go between the sizes.
              tabIndex={rows === hover.rows && columns === hover.columns ? 0 : -1}
              aria-label={t('tableInsert', { rows, columns })}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHover({ rows, columns })}
              onFocus={() => setHover({ rows, columns })}
              onClick={() => onPick(rows, columns)}
              className={cn('size-6 border', active ? 'border-foreground bg-foreground' : 'border-muted-foreground')}
            />
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('tableInsert', { rows: hover.rows, columns: hover.columns })}
      </p>
    </div>
  );
}

export function Toolbar({
  editor,
  actions,
  onLink,
  onImport,
}: {
  editor: Editor;
  actions: BlockItemActions;
  onLink: () => void;
  /** Brings in a table or a document from a file. */
  onImport: () => void;
}) {
  const t = useTranslations('editor');
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      paragraph: current.isActive('paragraph'),
      h1: current.isActive('heading', { level: 1 }),
      h2: current.isActive('heading', { level: 2 }),
      h3: current.isActive('heading', { level: 3 }),
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      link: current.isActive('link'),
      bullet: current.isActive('bulletList'),
      ordered: current.isActive('orderedList'),
      task: current.isActive('taskList'),
      quote: current.isActive('blockquote'),
      callout: current.isActive('callout'),
      codeBlock: current.isActive('codeBlock'),
      language: String(current.getAttributes('codeBlock').language ?? ''),
      table: current.isActive('table'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();
  const blockType = state.h1 ? 'h1' : state.h2 ? 'h2' : state.h3 ? 'h3' : 'paragraph';
  const lists = (close: () => void, className?: string) => (
    <>
      <MenuItem className={className} pressed={state.bullet} shortcut={`${MOD}+Shift+8`} onClick={() => {
          chain().toggleBulletList().run();
          close();
        }}>
        {t('bulletList')}
      </MenuItem>
      <MenuItem className={className} pressed={state.ordered} shortcut={`${MOD}+Shift+7`} onClick={() => {
          chain().toggleOrderedList().run();
          close();
        }}>
        {t('orderedList')}
      </MenuItem>
      <MenuItem className={className} pressed={state.task} shortcut={`${MOD}+Shift+9`} onClick={() => {
          chain().toggleTaskList().run();
          close();
        }}>
        {t('taskList')}
      </MenuItem>
    </>
  );

  return (
    <div className="grid gap-2">
      <div role="toolbar" aria-label={t('toolbarLabel')} className="-ml-2 flex flex-wrap items-center">
        <ToolButton label={t('undo')} shortcut={`${MOD}+Z`} disabled={!state.canUndo} onClick={() => chain().undo().run()}>
          <Icon name="undo" className="size-5" />
        </ToolButton>
        <ToolButton label={t('redo')} shortcut={`${MOD}+Shift+Z`} disabled={!state.canRedo} onClick={() => chain().redo().run()} className="max-sm:hidden sm:mr-2">
          <Icon name="redo" className="size-5" />
        </ToolButton>

        <label className="sr-only" htmlFor="editor-block-type">
          {t('blockType')}
        </label>
        <span className="relative inline-flex">
          <select
            id="editor-block-type"
            value={blockType}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'paragraph') chain().setParagraph().run();
              else chain().setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
            }}
            className={cn(tool, 'field-sizing-content appearance-none bg-transparent pr-6')}
          >
            <option value="paragraph">{t('paragraph')}</option>
            <option value="h1">{t('heading1')}</option>
            <option value="h2">{t('heading2')}</option>
            <option value="h3">{t('heading3')}</option>
          </select>
          <Icon name="down" className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
        </span>

        <ToolButton label={t('bold')} shortcut={`${MOD}+B`} pressed={state.bold} onClick={() => chain().toggleBold().run()}>
          <strong>{t('boldMark')}</strong>
        </ToolButton>
        <ToolButton label={t('italic')} shortcut={`${MOD}+I`} pressed={state.italic} onClick={() => chain().toggleItalic().run()}>
          <em>{t('italicMark')}</em>
        </ToolButton>
        <ToolButton label={t('link')} shortcut={`${MOD}+K`} pressed={state.link} onClick={onLink} className="max-sm:hidden">
          {t('linkShort')}
        </ToolButton>

        <Menu label={t('list')} className="max-sm:hidden">
          {(close) => lists(close)}
        </Menu>
        <Menu label={t('table')} className="max-sm:hidden">
          {(close) => (
            <TablePicker
              onPick={(rows, columns) => {
                insertTable(editor, rows, columns);
                close();
              }}
            />
          )}
        </Menu>
        <ToolButton label={t('image')} onClick={actions.openImage} className="max-[74rem]:hidden">
          {t('image')}
        </ToolButton>

        <Menu label={t('toolsMore')}>
          {(close) => {
            const act = (run: () => void) => () => {
              run();
              close();
            };
            return (
              <>
                {/* On a phone the row holds the few that are used all the time. */}
                <MenuItem className="sm:hidden" pressed={state.link} onClick={act(onLink)}>
                  {t('link')}
                </MenuItem>
                {lists(close, 'sm:hidden')}
                <MenuItem className="sm:hidden" onClick={act(() => insertTable(editor, 3, 3))}>
                  {t('table')}
                </MenuItem>
                <MenuItem className="min-[74rem]:hidden" onClick={act(actions.openImage)}>
                  {t('image')}
                </MenuItem>
                {state.canRedo ? (
                  <MenuItem className="sm:hidden" onClick={act(() => chain().redo().run())}>
                    {t('redo')}
                  </MenuItem>
                ) : null}
                <MenuItem pressed={state.strike} shortcut={`${MOD}+Shift+S`} onClick={act(() => chain().toggleStrike().run())}>
                  {t('strike')}
                </MenuItem>
                <MenuItem pressed={state.code} shortcut={`${MOD}+E`} onClick={act(() => chain().toggleCode().run())}>
                  {t('inlineCode')}
                </MenuItem>
                <MenuItem pressed={state.quote} shortcut={`${MOD}+Shift+B`} onClick={act(() => chain().toggleBlockquote().run())}>
                  {t('blockquote')}
                </MenuItem>
                <MenuItem pressed={state.codeBlock} shortcut={`${MOD}+${ALT}+C`} onClick={act(() => chain().toggleCodeBlock().run())}>
                  {t('codeBlock')}
                </MenuItem>
                <MenuItem onClick={act(actions.openMermaid)}>{t('mermaid')}</MenuItem>
                <MenuItem onClick={act(actions.openChart)}>{t('chart')}</MenuItem>
                <MenuItem onClick={act(() => chain().setHorizontalRule().run())}>{t('horizontalRule')}</MenuItem>
                <MenuItem onClick={act(onImport)}>{t('importTable')}</MenuItem>
                <div className={menuDivider} />
                <p className={menuHeading}>{t('callout')}</p>
                {EDITOR_CALLOUTS.map(({ tone, kind }) => (
                  <MenuItem key={kind} onClick={act(() => setCallout(editor, kind))}>
                    <span className={cn('size-2.5', `callout-dot-${tone}`)} aria-hidden="true" />
                    {t(`callout_${tone}`)}
                  </MenuItem>
                ))}
                {state.callout ? (
                  <MenuItem onClick={act(() => removeCallout(editor))}>{t('calloutRemove')}</MenuItem>
                ) : null}
              </>
            );
          }}
        </Menu>
      </div>

      {state.codeBlock ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="editor-code-language" className="text-sm text-muted-foreground">
            {t('codeLanguage')}
          </label>
          <input
            id="editor-code-language"
            list="editor-code-languages"
            value={state.language}
            placeholder={t('codeLanguageNone')}
            onChange={(event) =>
              editor
                .chain()
                .updateAttributes('codeBlock', { language: event.target.value.trim() === '' ? null : event.target.value.trim() })
                .run()
            }
            onKeyDown={(event) => {
              // The editor sits inside the page form; Enter here must not save the page.
              if (event.key === 'Enter') {
                event.preventDefault();
                editor.commands.focus();
              }
            }}
            className="field h-10 w-44 px-2 font-mono text-sm"
          />
          <datalist id="editor-code-languages">
            {CODE_LANGUAGES.map((language) => (
              <option key={language} value={language} />
            ))}
          </datalist>
        </div>
      ) : null}

      {state.table ? (
        <div role="toolbar" aria-label={t('tableToolbar')} className="-ml-2 flex flex-wrap items-center border-t border-border pt-2 text-sm">
          <ToolButton label={t('tableRowBefore')} onClick={() => chain().addRowBefore().run()}>
            {t('tableRowBefore')}
          </ToolButton>
          <ToolButton label={t('tableRowAfter')} onClick={() => chain().addRowAfter().run()}>
            {t('tableRowAfter')}
          </ToolButton>
          <ToolButton label={t('tableRowDelete')} onClick={() => chain().deleteRow().run()}>
            {t('tableRowDelete')}
          </ToolButton>
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          <ToolButton label={t('tableColumnBefore')} onClick={() => chain().addColumnBefore().run()}>
            {t('tableColumnBefore')}
          </ToolButton>
          <ToolButton label={t('tableColumnAfter')} onClick={() => chain().addColumnAfter().run()}>
            {t('tableColumnAfter')}
          </ToolButton>
          <ToolButton label={t('tableColumnDelete')} onClick={() => chain().deleteColumn().run()}>
            {t('tableColumnDelete')}
          </ToolButton>
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          {(
            [
              ['left', t('tableAlignLeft'), '⇤'],
              ['center', t('tableAlignCenter'), '↔'],
              ['right', t('tableAlignRight'), '⇥'],
              [null, t('tableAlignNone'), '∅'],
            ] as Array<[ColumnAlign, string, string]>
          ).map(([align, label, glyph]) => (
            <ToolButton key={String(align)} label={label} onClick={() => setColumnAlign(editor, align)}>
              {glyph}
            </ToolButton>
          ))}
          <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          <ToolButton label={t('tableDelete')} onClick={() => chain().deleteTable().run()}>
            {t('tableDelete')}
          </ToolButton>
          <span className="text-sm text-muted-foreground">{t('tableHeaderNote')}</span>
        </div>
      ) : null}
    </div>
  );
}
