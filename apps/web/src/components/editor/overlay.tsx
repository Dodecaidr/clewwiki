'use client';

import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import {
  blockAt,
  copyBlock,
  currentKind,
  deleteBlock,
  kindOfBlock,
  moveBlock,
  moveInTable,
  selectionProblem,
  setColumnAlign,
  tablePlace,
  turnBlock,
  turnProblem,
  turnSelection,
  isWrittenByOthers,
} from './commands';
import type { TablePlace, TurnProblem, TurnTarget } from './commands';
import { EditorIcon } from './editor-icons';
import { anchorTo, FloatingPanel } from './floating-panel';
import type { Anchor } from './floating-panel';
import { keys } from './keys';
import { MenuGroup, MenuLine, MenuRow } from './menu-row';
import { useNarrow } from './use-narrow';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * What the editor draws over the text: the handles beside a block, the bar at a
 * selection, the handles of a table, and what a link or a picture offers when
 * it is chosen. None of it is in the text field itself, where a screen reader
 * would read it as part of the page.
 */

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Marks {
  block: (Box & { pos: number; table: boolean }) | null;
  selection: Box | null;
  link: (Box & { href: string }) | null;
  image: (Box & { pos: number; src: string; alt: string; title: string }) | null;
  table: { place: TablePlace; whole: Box; cell: Box } | null;
}

const NONE: Marks = { block: null, selection: null, link: null, image: null, table: null };

const TURNS: Array<Array<TurnTarget>> = [
  ['paragraph', 'h2', 'h3', 'bullet', 'ordered', 'task', 'quote', 'code'],
  ['note', 'tip', 'warning', 'caution'],
];

const bar = 'z-20 flex max-w-full items-center border-2 border-foreground bg-background shadow-[0_0_0_4px_var(--color-background)]';
const barButton =
  'inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1 whitespace-nowrap px-2.5 hover:bg-secondary aria-expanded:bg-secondary aria-pressed:bg-secondary aria-pressed:shadow-[inset_0_-3px_0_var(--color-foreground)] max-sm:h-11 max-sm:min-w-11';

/** Keeps the selection in the text while a button over it is pressed. */
const keepSelection = (event: { preventDefault: () => void }): void => event.preventDefault();

/** The kinds a block can become. The ones it cannot are there as well, with the reason. */
export function TurnMenu({
  anchor,
  current,
  problem,
  onChoose,
  onClose,
}: {
  anchor: Anchor;
  current: string;
  problem: (target: TurnTarget) => TurnProblem | null | undefined;
  onChoose: (target: TurnTarget) => void;
  onClose: () => void;
}) {
  const t = useTranslations('editor');
  return (
    <FloatingPanel anchor={anchor} label={t('turnInto')} role="menu" width={300} onClose={onClose} className="py-1.5">
      <TurnRows current={current} problem={problem} onChoose={onChoose} />
    </FloatingPanel>
  );
}

function TurnRows({ current, problem, onChoose }: { current: string; problem: (target: TurnTarget) => TurnProblem | null | undefined; onChoose: (target: TurnTarget) => void }) {
  const t = useTranslations('editor');
  // One reason for all of them is said once, not under every name.
  const busy = TURNS.some((group) => group.some((target) => problem(target) === 'busy'));
  const rows = TURNS.map((group, index) => (
    <div key={group[0]} role="group">
      {index > 0 ? <MenuLine /> : null}
      {group.map((target) => {
        const why = problem(target);
        return why === undefined ? null : (
          <MenuRow
            key={target}
            icon={target}
            name={t(`turn_${target}`)}
            about={why === null || why === 'busy' ? undefined : t(`turnProblem_${why}`)}
            checked={current === target}
            disabled={why !== null}
            onChoose={() => onChoose(target)}
          />
        );
      })}
    </div>
  ));
  return (
    <>
      {busy ? <p className="px-4 pt-2 pb-2 text-sm">{t('turnProblem_busy')}</p> : null}
      {rows}
    </>
  );
}

export interface OverlayProps {
  editor: Editor;
  /** What the text stands in; every place is counted from its corner. */
  frame: RefObject<HTMLDivElement | null>;
  onInsertBelow: (anchor: Anchor, pos: number) => void;
  onLink: () => void;
  onReplaceImage: (pos: number) => void;
  /** Something is gone and one step back returns it. */
  onUndoable: (text: string) => void;
}

export function EditorOverlay({ editor, frame, onInsertBelow, onLink, onReplaceImage, onUndoable }: OverlayProps) {
  const t = useTranslations('editor');
  const narrow = useNarrow();
  const [marks, setMarks] = useState<Marks>(NONE);
  const hovered = useRef<number | null>(null);
  const [menu, setMenu] = useState<
    | { kind: 'block'; anchor: Anchor; pos: number; more: boolean }
    | { kind: 'turn' | 'row' | 'column'; anchor: Anchor }
    | null
  >(null);
  /** What a menu line under the pointer would delete. */
  const [doomed, setDoomed] = useState<'row' | 'column' | null>(null);
  const menuOpen = menu !== null;

  const measure = useEffectEvent(() => {
    const origin = frame.current?.getBoundingClientRect();
    if (!origin || editor.isDestroyed) return;
    const { state, view } = editor;
    const box = (rect: { left: number; top: number; right: number; bottom: number }): Box => ({
      left: Math.round(rect.left - origin.left),
      top: Math.round(rect.top - origin.top),
      width: Math.round(rect.right - rect.left),
      height: Math.round(rect.bottom - rect.top),
    });
    const domAt = (pos: number): Element | null => {
      const dom = view.nodeDOM(pos);
      return dom instanceof Element ? dom : null;
    };
    const next: Marks = { ...NONE };
    const { selection } = state;
    const active = view.hasFocus() || menuOpen;

    const at = blockAt(state.doc, menu?.kind === 'block' ? menu.pos : (hovered.current ?? selection.from));
    const blockDom = at && editor.isEditable && (hovered.current !== null || active) ? domAt(at.pos) : null;
    if (at && blockDom) next.block = { ...box(blockDom.getBoundingClientRect()), pos: at.pos, table: at.node.type.name === 'table' };

    if (selection instanceof NodeSelection && selection.node.type.name === 'image') {
      const dom = domAt(selection.from);
      const { src, alt, title } = selection.node.attrs as { src: string; alt: string | null; title: string | null };
      if (dom) next.image = { ...box(dom.getBoundingClientRect()), pos: selection.from, src, alt: alt ?? '', title: title ?? '' };
    } else if (active && selection instanceof TextSelection && state.doc.textBetween(selection.from, selection.to) !== '' && !selection.$from.parent.type.spec.code) {
      const from = view.coordsAtPos(selection.from, 1);
      const to = view.coordsAtPos(selection.to, -1);
      const oneLine = Math.abs(from.top - to.top) < 4;
      next.selection = box({ left: oneLine ? from.left : Math.min(from.left, to.left), right: oneLine ? to.right : from.right, top: from.top, bottom: to.bottom });
    } else if (active && selection.empty && editor.isActive('link')) {
      const { node } = view.domAtPos(selection.from);
      const link = (node instanceof Element ? node : node.parentElement)?.closest('a');
      if (link) next.link = { ...box(link.getBoundingClientRect()), href: String(editor.getAttributes('link').href ?? '') };
    }

    const place = active && editor.isEditable ? tablePlace(state) : null;
    if (place) {
      const { node } = view.domAtPos(selection.from);
      const cell = (node instanceof Element ? node : node.parentElement)?.closest('td, th');
      const table = cell?.closest('table');
      if (cell && table) next.table = { place, cell: box(cell.getBoundingClientRect()), whole: box(table.getBoundingClientRect()) };
    }
    setMarks((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
  });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let waiting = 0;
    const later = () => {
      cancelAnimationFrame(waiting);
      waiting = requestAnimationFrame(() => measure());
    };
    // The room beside the text belongs to it: that is where the handles are.
    const over = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
      const { left, right } = editor.view.dom.getBoundingClientRect();
      const found = editor.view.posAtCoords({ left: Math.min(Math.max(event.clientX, left + 4), right - 4), top: event.clientY });
      const pos = found ? (blockAt(editor.state.doc, found.inside >= 0 ? found.inside : found.pos)?.pos ?? null) : null;
      if (pos === null || pos === hovered.current) return;
      hovered.current = pos;
      later();
    };
    const out = () => {
      hovered.current = null;
      later();
    };
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      // What the pointer was over has moved; what is being written matters now.
      if (transaction.docChanged) hovered.current = null;
      later();
    };
    const size = new ResizeObserver(later);
    size.observe(element);
    size.observe(editor.view.dom);
    editor.on('transaction', changed);
    editor.on('focus', later);
    editor.on('blur', later);
    element.addEventListener('pointermove', over);
    element.addEventListener('pointerleave', out);
    element.addEventListener('load', later, true);
    element.addEventListener('scroll', later, true);
    later();
    return () => {
      cancelAnimationFrame(waiting);
      size.disconnect();
      editor.off('transaction', changed);
      editor.off('focus', later);
      editor.off('blur', later);
      element.removeEventListener('pointermove', over);
      element.removeEventListener('pointerleave', out);
      element.removeEventListener('load', later, true);
      element.removeEventListener('scroll', later, true);
    };
  }, [editor, frame]);
  useEffect(() => {
    const frameId = requestAnimationFrame(() => measure());
    return () => cancelAnimationFrame(frameId);
  }, [menu]);

  const close = () => {
    setMenu(null);
    setDoomed(null);
    editor.commands.focus(undefined, { scrollIntoView: false });
  };
  const act = (run: () => void) => () => {
    setMenu(null);
    setDoomed(null);
    run();
  };
  const format = (icon: ReactNode, label: string, mark: 'bold' | 'italic' | 'strike' | 'code', combination: string) => (
    <button
      type="button"
      aria-label={label}
      title={`${label}, ${keys(combination)}`}
      aria-pressed={editor.isActive(mark)}
      onMouseDown={keepSelection}
      onClick={() => editor.chain().focus().toggleMark(mark).run()}
      className={barButton}
    >
      {icon}
    </button>
  );

  const { block, selection, link, image, table } = marks;
  const chosen = menu?.kind === 'block' ? editor.state.doc.nodeAt(menu.pos) : null;
  const kindName = (kind: ReturnType<typeof kindOfBlock>, type: string): string =>
    t(`block_${kind === 'other' ? (['table', 'mermaidBlock', 'chartBlock', 'rawBlock', 'horizontalRule'].includes(type) ? type : 'other') : kind}` as 'block_other');

  return (
    <>
      {block && !narrow ? (
        <div className="absolute flex" style={{ left: -76, top: block.top - (block.table ? 30 : 6) }}>
          <button
            type="button"
            aria-label={t('insertBelow')}
            title={t('insertBelow')}
            onMouseDown={keepSelection}
            onClick={(event) => onInsertBelow(anchorTo(event.currentTarget), block.pos)}
            className="grid h-10 w-9 cursor-pointer place-items-center text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Icon name="plus" className="size-[1.125rem]" />
          </button>
          <button
            type="button"
            aria-label={t('blockMenu')}
            title={t('blockMenu')}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'block'}
            onMouseDown={keepSelection}
            onClick={(event) => setMenu({ kind: 'block', anchor: anchorTo(event.currentTarget), pos: block.pos, more: false })}
            className="grid h-10 w-9 cursor-pointer place-items-center text-muted-foreground hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground"
          >
            <EditorIcon name="grip" />
          </button>
        </div>
      ) : null}
      {menu?.kind === 'block' && block ? (
        <div aria-hidden className="pointer-events-none absolute bg-foreground/8" style={{ left: -8, top: block.top - 4, width: block.width + 16, height: block.height + 8 }} />
      ) : null}

      {menu?.kind === 'block' && chosen ? (
        <FloatingPanel key={String(menu.more)} anchor={menu.anchor} label={t('blockMenu')} role="menu" width={320} onClose={close} className="py-1.5">
          {menu.more ? (
            <TurnRows current={kindOfBlock(chosen)} problem={(target) => {
                const why = turnProblem(chosen, target);
                return why === null && isWrittenByOthers(editor, menu.pos) ? 'busy' : why;
              }} onChoose={(target) => act(() => turnBlock(editor, menu.pos, target))()} />
          ) : (
            <>
              {turnProblem(chosen, 'paragraph') === undefined ? null : (
                <>
                  <MenuGroup>{t('turnInto')}</MenuGroup>
                  {(['paragraph', 'h2', 'bullet', 'warning'] as const)
                    .filter((target) => target !== kindOfBlock(chosen) && turnProblem(chosen, target) === null && !isWrittenByOthers(editor, menu.pos))
                    .slice(0, 3)
                    .map((target) => (
                      <MenuRow key={target} icon={target} name={t(`turn_${target}`)} onChoose={act(() => turnBlock(editor, menu.pos, target))} />
                    ))}
                  <MenuRow icon="paragraph" name={t('turnOther')} onChoose={() => setMenu({ ...menu, more: true })} />
                  <MenuLine />
                </>
              )}
              <MenuRow icon="up" name={t('moveUp')} keys={keys('Alt+Up')} disabled={menu.pos === 0} onChoose={act(() => moveBlock(editor, menu.pos, -1))} />
              <MenuRow
                icon="down"
                name={t('moveDown')}
                keys={keys('Alt+Down')}
                disabled={menu.pos + chosen.nodeSize >= editor.state.doc.content.size}
                onChoose={act(() => moveBlock(editor, menu.pos, 1))}
              />
              <MenuRow icon="copy" name={t('copyBlock')} keys={keys('Mod+Shift+D')} onChoose={act(() => copyBlock(editor, menu.pos))} />
              <MenuLine />
              <MenuRow
                icon="delete"
                danger
                name={t('deleteBlock', { what: kindName(kindOfBlock(chosen), chosen.type.name) })}
                onChoose={act(() => {
                  if (deleteBlock(editor, menu.pos)) onUndoable(t('blockDeleted'));
                })}
              />
            </>
          )}
        </FloatingPanel>
      ) : null}

      {selection && !narrow && editor.isEditable && menu?.kind !== 'block' ? (
        <div
          role="toolbar"
          aria-label={t('selectionBar')}
          className={cn(bar, 'absolute')}
          style={{ left: Math.max(0, Math.min(selection.left, (frame.current?.clientWidth ?? 0) - 400)), top: selection.top - 52 }}
        >
          {format(<strong>{t('boldMark')}</strong>, t('bold'), 'bold', 'Mod+B')}
          {format(<em>{t('italicMark')}</em>, t('italic'), 'italic', 'Mod+I')}
          {format(<s>{t('strikeMark')}</s>, t('strike'), 'strike', 'Mod+Shift+S')}
          {format(<EditorIcon name="code" />, t('inlineCode'), 'code', 'Mod+E')}
          <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 bg-border" />
          <button type="button" title={`${t('link')}, ${keys('Mod+K')}`} aria-pressed={editor.isActive('link')} onMouseDown={keepSelection} onClick={onLink} className={barButton}>
            {t('link')}
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'turn'}
            aria-label={t('turnInto')}
            onMouseDown={keepSelection}
            onClick={(event) => setMenu({ kind: 'turn', anchor: anchorTo(event.currentTarget) })}
            className={barButton}
          >
            {t(`kind_${currentKind(editor.state)}`)}
            <Icon name="down" />
          </button>
        </div>
      ) : null}
      {menu?.kind === 'turn' ? (
        <TurnMenu
          anchor={menu.anchor}
          current={currentKind(editor.state)}
          problem={(target) => selectionProblem(editor.state, target)}
          onChoose={(target) => act(() => turnSelection(editor, target))()}
          onClose={close}
        />
      ) : null}

      {link && !menu ? <LinkBar key={link.href} box={link} href={link.href} editor={editor} onEdit={onLink} /> : null}
      {image ? (
        <ImageBar
          key={image.pos}
          image={image}
          frame={frame}
          editor={editor}
          onReplace={() => onReplaceImage(image.pos)}
          onDeleted={() => onUndoable(t('imageDeleted'))}
        />
      ) : null}

      {table && !narrow ? (
        <>
          {doomed ? (
            <div
              aria-hidden
              className="pointer-events-none absolute border-2 border-destructive bg-destructive/12"
              style={
                doomed === 'column'
                  ? { left: table.cell.left, width: table.cell.width, top: table.whole.top, height: table.whole.height }
                  : { left: table.whole.left, width: table.whole.width, top: table.cell.top, height: table.cell.height }
              }
            />
          ) : null}
          <TableHandle
            label={t('tableRowMenu', { number: table.place.row + 1 })}
            open={menu?.kind === 'row'}
            style={{ left: Math.max(-28, table.whole.left - 28), top: table.cell.top, width: 24, height: table.cell.height }}
            onOpen={(anchor) => setMenu({ kind: 'row', anchor })}
          />
          <TableHandle
            label={t('tableColumnMenu', { name: table.place.name || String(table.place.column + 1) })}
            open={menu?.kind === 'column'}
            style={{ left: table.cell.left + table.cell.width / 2 - 22, top: table.whole.top - 26, width: 44, height: 24 }}
            onOpen={(anchor) => setMenu({ kind: 'column', anchor })}
          />
          <div className="absolute flex items-center gap-2" style={{ left: 0, right: 0, top: table.whole.top + table.whole.height + 12 }}>
            <Button size="sm" variant="outline" className="min-h-9 px-3" onMouseDown={keepSelection} onClick={() => addRowAtEnd(editor)}>
              <Icon name="plus" />
              {t('tableAddRow')}
            </Button>
            <Button size="sm" variant="outline" className="min-h-9 px-3" onMouseDown={keepSelection} onClick={() => addColumnAtEnd(editor)}>
              <Icon name="plus" />
              {t('tableAddColumn')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="-mr-3 ml-auto min-h-9 px-3 text-destructive"
              onMouseDown={keepSelection}
              onClick={() => {
                if (editor.chain().focus().deleteTable().run()) onUndoable(t('tableDeleted'));
              }}
            >
              {t('tableDelete')}
            </Button>
          </div>
        </>
      ) : null}
      {(menu?.kind === 'row' || menu?.kind === 'column') && table ? (
        <TableMenu
          editor={editor}
          what={menu.kind}
          anchor={menu.anchor}
          place={table.place}
          act={act}
          onDoom={(over) => setDoomed(over ? (menu.kind as 'row' | 'column') : null)}
          onUndoable={onUndoable}
          onClose={close}
        />
      ) : null}
    </>
  );
}

/** The caret goes to the last row or column first, so that what is added is added at the end. */
function atEndOfTable(editor: Editor, what: 'row' | 'column'): void {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== 'table') continue;
    const table = $from.node(depth);
    const start = $from.start(depth);
    const row = what === 'row' ? table.childCount - 1 : $from.index(depth);
    let at = start;
    for (let index = 0; index < row; index += 1) at += table.child(index).nodeSize;
    const cells = table.child(row);
    const cell = what === 'column' ? cells.childCount - 1 : Math.min($from.index(depth + 1), cells.childCount - 1);
    at += 1;
    for (let index = 0; index < cell; index += 1) at += cells.child(index).nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(at + 1))));
    return;
  }
}

export function addRowAtEnd(editor: Editor): void {
  atEndOfTable(editor, 'row');
  editor.chain().focus().addRowAfter().run();
  atEndOfTable(editor, 'row');
}

export function addColumnAtEnd(editor: Editor): void {
  atEndOfTable(editor, 'column');
  editor.chain().focus().addColumnAfter().run();
  atEndOfTable(editor, 'column');
}

function TableHandle({ label, open, style, onOpen }: { label: string; open: boolean; style: React.CSSProperties; onOpen: (anchor: Anchor) => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onMouseDown={keepSelection}
      onClick={(event) => onOpen(anchorTo(event.currentTarget))}
      style={style}
      className="absolute grid cursor-pointer place-items-center border border-foreground bg-background hover:bg-secondary aria-expanded:bg-foreground aria-expanded:text-background"
    >
      <Icon name="more" />
    </button>
  );
}

export function TableMenu({
  editor,
  what,
  anchor,
  place,
  act,
  onDoom,
  onUndoable,
  onClose,
}: {
  editor: Editor;
  what: 'row' | 'column';
  anchor: Anchor;
  place: TablePlace;
  act: (run: () => void) => () => void;
  onDoom: (over: boolean) => void;
  onUndoable: (text: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('editor');
  const chain = () => editor.chain().focus();
  const name = place.name || String(place.column + 1);
  if (what === 'row') {
    const head = place.row === 0;
    return (
      <FloatingPanel anchor={anchor} label={t('tableRowMenu', { number: place.row + 1 })} role="menu" width={320} onClose={onClose} className="py-1.5">
        <MenuGroup>{head ? t('tableHead') : t('tableRowName', { number: place.row + 1 })}</MenuGroup>
        <MenuRow icon="rowUp" name={t('tableAddAbove')} disabled={head} about={head ? t('tableHeadFirst') : undefined} onChoose={act(() => chain().addRowBefore().run())} />
        <MenuRow icon="rowDown" name={t('tableAddBelow')} onChoose={act(() => chain().addRowAfter().run())} />
        <MenuRow icon="up" name={t('tableMoveUp')} disabled={place.row <= 1} onChoose={act(() => moveInTable(editor, 'row', -1))} />
        <MenuRow icon="down" name={t('tableMoveDown')} disabled={head || place.row === place.rows - 1} onChoose={act(() => moveInTable(editor, 'row', 1))} />
        <MenuLine />
        <MenuRow
          icon="delete"
          danger={!head}
          disabled={head}
          name={t('tableRowDelete')}
          onHover={onDoom}
          onChoose={act(() => {
            if (chain().deleteRow().run()) onUndoable(t('tableRowDeleted'));
          })}
        />
      </FloatingPanel>
    );
  }
  return (
    <FloatingPanel anchor={anchor} label={t('tableColumnMenu', { name })} role="menu" width={330} onClose={onClose} className="py-1.5">
      <MenuGroup>{t('tableColumnName', { name })}</MenuGroup>
      <MenuRow icon="columnLeft" name={t('tableAddLeft')} onChoose={act(() => chain().addColumnBefore().run())} />
      <MenuRow icon="columnRight" name={t('tableAddRight')} onChoose={act(() => chain().addColumnAfter().run())} />
      <MenuRow icon="left" name={t('tableMoveLeft')} disabled={place.column === 0} onChoose={act(() => moveInTable(editor, 'column', -1))} />
      <MenuRow icon="right" name={t('tableMoveRight')} disabled={place.column === place.columns - 1} onChoose={act(() => moveInTable(editor, 'column', 1))} />
      <MenuLine />
      <div className="px-4 py-1.5">
        <div role="group" aria-label={t('tableAlign')} className="seg w-full *:flex-1">
          {(['left', 'center', 'right'] as const).map((align) => (
            <button
              key={align}
              type="button"
              role="menuitemradio"
              aria-checked={(place.align ?? 'left') === align}
              onClick={act(() => setColumnAlign(editor, align === 'left' && place.align === null ? null : align))}
            >
              {t(`tableAlign_${align}`)}
            </button>
          ))}
        </div>
      </div>
      <MenuLine />
      <MenuRow
        icon="delete"
        danger={place.columns > 1}
        disabled={place.columns === 1}
        about={place.columns === 1 ? t('tableLastColumn') : undefined}
        name={t('tableColumnDelete', { name })}
        onHover={onDoom}
        onChoose={act(() => {
          if (chain().deleteColumn().run()) onUndoable(t('tableColumnDeleted', { name }));
        })}
      />
    </FloatingPanel>
  );
}

const titles = new Map<string, string>();

/** What a link in the text leads to, while the caret is in it. */
function LinkBar({ box, href, editor, onEdit }: { box: Box; href: string; editor: Editor; onEdit: () => void }) {
  const t = useTranslations('editor');
  const [title, setTitle] = useState(() => titles.get(href) ?? null);
  const pageId = /^\/spaces\/[^/]+\/pages\/([0-9a-f-]{36})/i.exec(href)?.[1];
  useEffect(() => {
    if (!pageId || titles.has(href)) return;
    let gone = false;
    void fetch(`/api/v1/pages/${pageId}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ title?: string }>) : null))
      .then((page) => {
        if (!page?.title) return;
        titles.set(href, page.title);
        if (!gone) setTitle(page.title);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [href, pageId]);
  return (
    <div role="toolbar" aria-label={t('linkBar')} className={cn(bar, 'absolute text-base max-sm:inset-x-0')} style={{ left: Math.max(0, box.left), top: box.top + box.height + 6 }}>
      <span className="max-w-64 min-w-0 truncate px-3 text-sm text-muted-foreground" title={href}>
        {title ?? href}
      </span>
      <a href={href} target="_blank" rel="noopener noreferrer" className={barButton}>
        {t('linkOpen')}
      </a>
      {editor.isEditable ? (
        <>
          <button type="button" onMouseDown={keepSelection} onClick={onEdit} className={barButton}>
            {t('blockEdit')}
          </button>
          <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()} className={barButton}>
            {t('linkRemove')}
          </button>
        </>
      ) : null}
    </div>
  );
}

/** What a picture says to those who do not see it, and what stands under it. */
function ImageBar({
  image,
  frame,
  editor,
  onReplace,
  onDeleted,
}: {
  image: NonNullable<Marks['image']>;
  frame: OverlayProps['frame'];
  editor: Editor;
  onReplace: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('editor');
  const [alt, setAlt] = useState(image.alt);
  const [title, setTitle] = useState(image.title);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [element, page] = [bar.current, frame.current];
    if (!element || !page) return;
    const size = new ResizeObserver(() => page.style.setProperty('--image-room', `${element.offsetHeight + 24}px`));
    size.observe(element);
    // Below the edge of the screen nobody would learn that it is there.
    const look = requestAnimationFrame(() => element.scrollIntoView({ block: 'nearest' }));
    return () => {
      cancelAnimationFrame(look);
      size.disconnect();
      page.style.removeProperty('--image-room');
    };
  }, [frame]);
  const write = (attrs: { alt?: string; title?: string | null }) => {
    const node = editor.state.doc.nodeAt(image.pos);
    if (node?.type.name !== 'image') return;
    const tr = editor.state.tr.setNodeMarkup(image.pos, undefined, { ...node.attrs, ...attrs });
    editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, image.pos)));
  };
  const fields = [
    { id: 'image-alt', label: t('imageAlt'), about: t('imageAltHint'), value: alt, change: (value: string) => (setAlt(value), write({ alt: value })) },
    { id: 'image-caption', label: t('imageCaption'), about: t('imageCaptionHint'), value: title, change: (value: string) => (setTitle(value), write({ title: value === '' ? null : value })) },
  ];
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute outline-2 outline-offset-4 outline-foreground" style={{ left: image.left, top: image.top, width: image.width, height: image.height }} />
      <div ref={bar} className="absolute z-20 w-full max-w-[44rem] scroll-my-4 border-2 border-foreground bg-background" style={{ left: 0, top: image.top + image.height + 12 }}>
        <div role="toolbar" aria-label={t('image')} className="flex flex-wrap border-b border-border">
          {editor.isEditable ? (
            <button type="button" onClick={onReplace} className={barButton}>
              {t('imageReplace')}
            </button>
          ) : null}
          <a href={image.src} target="_blank" rel="noopener noreferrer" className={barButton}>
            {t('linkOpen')}
          </a>
          {editor.isEditable ? (
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().deleteSelection().run();
                onDeleted();
              }}
              className={cn(barButton, 'text-destructive')}
            >
              {t('blockDelete')}
            </button>
          ) : null}
        </div>
        {editor.isEditable ? (
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            {fields.map((entry) => (
              <div key={entry.id} className="grid content-start gap-1.5 text-sm">
                <label htmlFor={entry.id} className="font-semibold">
                  {entry.label}
                </label>
                <input
                  id={entry.id}
                  aria-describedby={`${entry.id}-about`}
                  value={entry.value}
                  autoComplete="off"
                  className="field h-11 w-full px-3 text-base"
                  onChange={(event) => entry.change(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
                    event.preventDefault();
                    editor.commands.focus(image.pos + 1);
                  }}
                />
                <p id={`${entry.id}-about`} className="text-muted-foreground">
                  {entry.about}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
