'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { BLOCK_ITEMS } from './block-items';
import type { BlockItem } from './block-items';
import { CODE_LANGUAGES, currentKind, moveBlock, selectionProblemNow, tablePlace, blockAt, copyBlock, deleteBlock, turnSelection } from './commands';
import type { TurnTarget } from './commands';
import { EditorIcon } from './editor-icons';
import { anchorTo, FloatingPanel } from './floating-panel';
import type { Anchor } from './floating-panel';
import { keys } from './keys';
import { MenuLine, MenuRow } from './menu-row';
import { addColumnAtEnd, addRowAtEnd, TableMenu, TurnMenu } from './overlay';
import { InsertMenu } from './slash-menu';
import { useKeyboardInset, useNarrow } from './use-narrow';
import { Icon } from '@/components/icons';
import { cn } from '@/lib/utils';

/**
 * The tools over the text: one line that never changes its height. What only a
 * table, a picture or a link needs stands at the thing itself.
 *
 * The bar is one stop of the Tab key; the arrows go along it. On a phone it
 * stands at the bottom, over the keyboard.
 */

export interface ToolbarProps {
  editor: Editor;
  onInsert: (item: BlockItem, below?: number) => void;
  onLink: () => void;
  onImport: () => void;
  onFind: () => void;
  onHelp: () => void;
  onUndoable: (text: string) => void;
}

type OpenMenu = { kind: 'insert' | 'turn' | 'list' | 'more' | 'block' | 'row' | 'column'; anchor: Anchor };

const tool =
  'inline-flex h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap px-2.5 text-[0.9375rem] hover:bg-secondary disabled:pointer-events-none disabled:opacity-45 ' +
  'aria-expanded:bg-secondary aria-expanded:shadow-[inset_0_-3px_0_var(--color-foreground)] aria-pressed:bg-secondary aria-pressed:shadow-[inset_0_-3px_0_var(--color-foreground)] max-sm:h-12 max-sm:min-w-11 max-sm:text-base';

function Tool({
  label,
  combination,
  pressed,
  open,
  disabled,
  className,
  onClick,
  children,
}: {
  label: string;
  combination?: string;
  pressed?: boolean;
  open?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: (anchor: Anchor) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-tool
      tabIndex={-1}
      aria-label={label}
      title={combination ? `${label}, ${keys(combination)}` : label}
      aria-pressed={pressed}
      aria-expanded={open}
      aria-haspopup={open === undefined ? undefined : 'menu'}
      disabled={disabled}
      // Keep the editor's selection: a toolbar click must act on it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => onClick(anchorTo(event.currentTarget))}
      className={cn(tool, className)}
    >
      {children}
    </button>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border max-sm:hidden @max-[43rem]:hidden" />;

/** Moves along the bar with the arrows, and back to the text with Escape. */
function useAlongTheBar(editor: Editor) {
  const ref = useRef<HTMLDivElement>(null);
  const tools = (): HTMLElement[] => [...(ref.current?.querySelectorAll<HTMLElement>('[data-tool]:not(:disabled)') ?? [])].filter((entry) => entry.offsetParent !== null);
  useEffect(() => {
    // Whatever becomes hidden or unavailable, one tool can always be reached.
    const all = tools();
    if (all.length > 0 && !all.some((entry) => entry.tabIndex === 0)) all[0]!.tabIndex = 0;
  });
  return {
    ref,
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        editor.commands.focus();
        return;
      }
      if (!(event.target as HTMLElement).matches('[data-tool]')) return;
      const all = tools();
      const at = all.indexOf(event.target as HTMLElement);
      const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const chosen = all[(next + all.length) % all.length]!;
      for (const entry of ref.current?.querySelectorAll<HTMLElement>('[data-tool]') ?? []) entry.tabIndex = entry === chosen ? 0 : -1;
      chosen.focus();
    },
  };
}

const LISTS: TurnTarget[] = ['bullet', 'ordered', 'task'];
const LIST_KEYS: Partial<Record<TurnTarget, string>> = { bullet: 'Mod+Shift+8', ordered: 'Mod+Shift+7', task: 'Mod+Shift+9' };

export function Toolbar({ editor, onInsert, onLink, onImport, onFind, onHelp, onUndoable }: ToolbarProps) {
  const t = useTranslations('editor');
  const narrow = useNarrow();
  const inset = useKeyboardInset();
  const along = useAlongTheBar(editor);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      kind: currentKind(now.state),
      editable: now.isEditable,
      bold: now.isActive('bold'),
      italic: now.isActive('italic'),
      strike: now.isActive('strike'),
      code: now.isActive('code'),
      link: now.isActive('link'),
      list: now.isActive('bulletList') || now.isActive('orderedList') || now.isActive('taskList'),
      codeBlock: now.isActive('codeBlock'),
      language: String(now.getAttributes('codeBlock').language ?? ''),
      table: tablePlace(now.state),
      canUndo: now.can().undo(),
      canRedo: now.can().redo(),
      block: blockAt(now.state.doc, now.state.selection.from)?.pos ?? null,
    }),
  });

  const locked = state.editable ? undefined : '*:opacity-45';
  const chain = () => editor.chain().focus();
  const open = (kind: OpenMenu['kind']) => (anchor: Anchor) => setMenu(menu?.kind === kind ? null : { kind, anchor });
  const close = () => {
    setMenu(null);
    editor.commands.focus(undefined, { scrollIntoView: false });
  };
  const act = (run: () => void) => () => {
    setMenu(null);
    run();
  };
  const itemNamed = (id: string): BlockItem => BLOCK_ITEMS.find((item) => item.id === id)!;

  const undo = (
    <Tool label={t('undo')} combination="Mod+Z" disabled={!state.canUndo} onClick={() => chain().undo().run()}>
      <Icon name="undo" className="size-5" />
    </Tool>
  );
  const insert = (
    <Tool label={t('insertLabel')} open={menu?.kind === 'insert'} onClick={open('insert')} className="mx-2 border border-foreground px-3.5 font-semibold max-sm:mx-0 max-sm:mr-1 max-sm:h-10">
      <Icon name="plus" />
      {t('insert')}
    </Tool>
  );
  const kind = (
    <Tool label={t('kindOfBlock', { kind: t(`kind_${state.kind}`) })} open={menu?.kind === 'turn'} onClick={open('turn')} className={narrow ? undefined : 'min-w-30 justify-between'}>
      {t(`kind_${state.kind}`)}
      <Icon name="down" />
    </Tool>
  );
  const marks = (
    <>
      <Tool label={t('bold')} combination="Mod+B" pressed={state.bold} onClick={() => chain().toggleBold().run()}>
        <strong>{t('boldMark')}</strong>
      </Tool>
      <Tool label={t('italic')} combination="Mod+I" pressed={state.italic} onClick={() => chain().toggleItalic().run()}>
        <em>{t('italicMark')}</em>
      </Tool>
      <Tool label={t('link')} combination="Mod+K" pressed={state.link} onClick={onLink} className="@max-[32.5rem]:hidden">
        {narrow ? <EditorIcon name="link" /> : t('link')}
      </Tool>
    </>
  );
  const list = (
    <Tool label={t('list')} open={menu?.kind === 'list'} pressed={state.list || undefined} onClick={open('list')}>
      {t('list')}
      <Icon name="down" />
    </Tool>
  );
  const language = state.codeBlock ? (
    <label className="ml-2 inline-flex shrink-0 items-center gap-2 text-sm">
      {t('codeLanguage')}
      <input
        list="editor-code-languages"
        value={state.language}
        placeholder={t('codeLanguageNone')}
        onChange={(event) => {
          const value = event.target.value.trim();
          editor.chain().updateAttributes('codeBlock', { language: value === '' ? null : value }).run();
        }}
        onKeyDown={(event) => {
          // The editor sits inside the page form; Enter here must not save the page.
          if (event.key !== 'Enter') return;
          event.preventDefault();
          editor.commands.focus();
        }}
        className="field h-10 w-32 px-2 font-mono text-sm"
      />
      <datalist id="editor-code-languages">
        {CODE_LANGUAGES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </label>
  ) : null;

  const { block, table } = state;
  const menus = (
    <>
      {menu?.kind === 'insert' ? <InsertMenu anchor={menu.anchor} onClose={close} onChoose={(item) => act(() => onInsert(item))()} /> : null}
      {menu?.kind === 'turn' ? (
        <TurnMenu
          anchor={menu.anchor}
          current={state.kind}
          problem={(target) => selectionProblemNow(editor, target)}
          onChoose={(target) => act(() => turnSelection(editor, target))()}
          onClose={close}
        />
      ) : null}
      {menu?.kind === 'list' ? (
        <FloatingPanel anchor={menu.anchor} label={t('list')} role="menu" width={300} onClose={close} className="py-1.5">
          {LISTS.map((target) => {
            const why = state.kind === target ? null : selectionProblemNow(editor, target);
            return (
              <MenuRow
                key={target}
                icon={target as 'bullet'}
                name={t(`turn_${target}`)}
                keys={keys(LIST_KEYS[target]!)}
                checked={state.kind === target}
                disabled={why !== null}
                about={why ? t(`turnProblem_${why}`) : undefined}
                // The same line again gives the paragraphs back.
                onChoose={act(() => turnSelection(editor, state.kind === target ? 'paragraph' : target))}
              />
            );
          })}
        </FloatingPanel>
      ) : null}
      {menu?.kind === 'more' ? (
        <FloatingPanel anchor={menu.anchor} label={t('toolsMore')} role="menu" width={340} onClose={close} className="py-1.5">
          {table ? (
            <>
              <MenuRow icon="rowDown" name={t('tableRowMenu', { number: table.row + 1 })} onChoose={() => setMenu({ ...menu, kind: 'row' })} />
              <MenuRow icon="columnRight" name={t('tableColumnMenu', { name: table.name || String(table.column + 1) })} onChoose={() => setMenu({ ...menu, kind: 'column' })} />
              <MenuLine />
            </>
          ) : null}
          <MenuRow icon="strike" name={t('strike')} keys={keys('Mod+Shift+S')} checked={state.strike} onChoose={act(() => chain().toggleStrike().run())} />
          <MenuRow icon="code" name={t('inlineCode')} keys={keys('Mod+E')} checked={state.code} onChoose={act(() => chain().toggleCode().run())} />
          <MenuLine />
          <MenuRow icon="table" name={t('importTable')} about={t('importAbout')} onChoose={act(onImport)} />
          <MenuRow icon="keys" name={t('keysTitle')} keys={keys('Mod+/')} onChoose={act(onHelp)} />
        </FloatingPanel>
      ) : null}
      {menu?.kind === 'block' && block !== null ? (
        <FloatingPanel anchor={menu.anchor} label={t('blockMenu')} role="menu" width={320} onClose={close} className="py-1.5">
          <MenuRow icon="up" name={t('moveUp')} disabled={block === 0} onChoose={act(() => moveBlock(editor, block, -1))} />
          <MenuRow
            icon="down"
            name={t('moveDown')}
            disabled={block + (editor.state.doc.nodeAt(block)?.nodeSize ?? 0) >= editor.state.doc.content.size}
            onChoose={act(() => moveBlock(editor, block, 1))}
          />
          <MenuRow icon="copy" name={t('copyBlock')} onChoose={act(() => copyBlock(editor, block))} />
          <MenuLine />
          <MenuRow
            icon="delete"
            danger
            name={t('blockDeleteWhole')}
            onChoose={act(() => {
              if (deleteBlock(editor, block)) onUndoable(t('blockDeleted'));
            })}
          />
        </FloatingPanel>
      ) : null}
      {(menu?.kind === 'row' || menu?.kind === 'column') && table ? (
        <TableMenu editor={editor} what={menu.kind} anchor={menu.anchor} place={table} act={act} onDoom={() => undefined} onUndoable={onUndoable} onClose={close} />
      ) : null}
    </>
  );

  if (narrow) {
    return (
      <>
        <div
          {...along}
          role="toolbar"
          aria-label={t('toolbarLabel')}
          data-docked
          inert={!state.editable}
          className={cn('fixed inset-x-0 z-40 flex h-13 items-center overflow-x-auto border-t-2 border-foreground bg-background px-2 [scrollbar-width:none]', locked)}
          style={{ bottom: inset }}
        >
          {table ? (
            <>
              <Tool label={t('tableAddRow')} onClick={() => addRowAtEnd(editor)}>
                + {t('tableAddRow')}
              </Tool>
              <Tool label={t('tableAddColumn')} onClick={() => addColumnAtEnd(editor)}>
                + {t('tableAddColumn')}
              </Tool>
              <Tool label={t('tableRowMenu', { number: table.row + 1 })} open={menu?.kind === 'row'} onClick={open('row')}>
                {t('tableAddRow')}
                <Icon name="down" />
              </Tool>
              <Tool label={t('tableColumnMenu', { name: table.name || String(table.column + 1) })} open={menu?.kind === 'column'} onClick={open('column')}>
                {t('tableAddColumn')}
                <Icon name="down" />
              </Tool>
              {undo}
              {marks}
              <Tool
                label={t('tableDelete')}
                className="text-destructive"
                onClick={() => {
                  if (chain().deleteTable().run()) onUndoable(t('tableDeleted'));
                }}
              >
                {t('blockDelete')}
              </Tool>
            </>
          ) : (
            <>
              {insert}
              {undo}
              <Tool label={t('blockMenu')} open={menu?.kind === 'block'} onClick={open('block')}>
                {t('block')}
              </Tool>
              {kind}
              {marks}
              {list}
              {language}
            </>
          )}
        </div>
        {menus}
      </>
    );
  }

  return (
    <div {...along} role="toolbar" aria-label={t('toolbarLabel')} inert={!state.editable} className={cn('-ml-2.5 flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]', locked)}>
      {undo}
      <Tool label={t('redo')} combination="Mod+Shift+Z" disabled={!state.canRedo} onClick={() => chain().redo().run()} className="@max-[34rem]:hidden">
        <Icon name="redo" className="size-5" />
      </Tool>
      {insert}
      {kind}
      <Divider />
      {marks}
      <Divider />
      {/* What does not fit is left to "Insert", which has all of it. */}
      <span className="contents @max-[43rem]:hidden">{list}</span>
      <Tool label={t('insert_table')} disabled={table !== null} onClick={() => onInsert(itemNamed('table'))} className="@max-[53rem]:hidden">
        {t('insert_table')}
      </Tool>
      <Tool label={t('insert_image')} onClick={() => onInsert(itemNamed('image'))} className="@max-[53rem]:hidden">
        {t('insert_image')}
      </Tool>
      <Tool label={t('toolsMore')} open={menu?.kind === 'more'} onClick={open('more')}>
        {t('toolsMore')}
        <Icon name="down" />
      </Tool>
      {language}
      <Tool label={t('find')} combination="Mod+F" onClick={onFind} className="sticky right-0 ml-auto bg-background">
        <Icon name="search" className="size-5" />
      </Tool>
      {menus}
    </div>
  );
}
