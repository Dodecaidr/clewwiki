'use client';

import { Extension } from '@tiptap/core';
import type { Editor, Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useId, useRef } from 'react';

import { BLOCK_GROUPS, BLOCK_ITEMS } from './block-items';
import type { BlockItem } from './block-items';
import { FloatingPanel } from './floating-panel';
import type { Anchor } from './floating-panel';
import { MenuGroup, MenuRow, RowText, rowClass } from './menu-row';
import { usePopupAria } from './use-popup-aria';
import { cn } from '@/lib/utils';

/**
 * The "/" menu: type a slash, then a few letters, and pick a block.
 *
 * ProseMirror owns the text and the key presses; React owns the list. The
 * suggestion plugin reports what was typed and where, the list is rendered
 * from that, and the plugin hands arrow keys, Enter and Escape to the menu
 * while it is open.
 */

export interface SlashMenuState {
  open: boolean;
  items: BlockItem[];
  index: number;
  query: string;
  rect: DOMRect | null;
  range: Range | null;
}

export const CLOSED_SLASH_MENU: SlashMenuState = {
  open: false,
  items: [],
  index: 0,
  query: '',
  rect: null,
  range: null,
};

export interface SlashMenuBridge {
  items: (query: string) => BlockItem[];
  update: (state: SlashMenuState | ((previous: SlashMenuState) => SlashMenuState)) => void;
  choose: (editor: Editor, range: Range, item: BlockItem) => void;
  /** The current menu state, read synchronously by the key handler. */
  current: () => SlashMenuState;
}

export function createSlashCommand(bridge: SlashMenuBridge) {
  return Extension.create({
    name: 'slashCommand',
    // An open menu has the keys before a table or a list does.
    priority: 1100,
    addProseMirrorPlugins() {
      const editor = this.editor;
      return [
        Suggestion<BlockItem, BlockItem>({
          editor,
          pluginKey: new PluginKey('slashCommand'),
          char: '/',
          allowSpaces: false,
          // Not inside code, where a slash is just a slash.
          allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
          items: ({ query }) => bridge.items(query),
          command: ({ range, props }) => bridge.choose(editor, range, props),
          render: () => ({
            onStart: (props) =>
              bridge.update({
                open: true,
                items: props.items,
                index: 0,
                query: props.query,
                rect: props.clientRect?.() ?? null,
                range: props.range,
              }),
            onUpdate: (props) =>
              bridge.update((previous) => ({
                open: true,
                items: props.items,
                index: Math.min(previous.index, Math.max(0, props.items.length - 1)),
                query: props.query,
                rect: props.clientRect?.() ?? null,
                range: props.range,
              })),
            onExit: () => bridge.update(CLOSED_SLASH_MENU),
            onKeyDown: ({ event }) => {
              const state = bridge.current();
              if (!state.open) return false;
              if (event.key === 'Escape') {
                bridge.update(CLOSED_SLASH_MENU);
                return true;
              }
              if (state.items.length === 0) return false;
              if (event.key === 'ArrowDown') {
                bridge.update({ ...state, index: (state.index + 1) % state.items.length });
                return true;
              }
              if (event.key === 'ArrowUp') {
                bridge.update({ ...state, index: (state.index - 1 + state.items.length) % state.items.length });
                return true;
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                const item = state.items[state.index];
                if (item && state.range) bridge.choose(editor, state.range, item);
                return true;
              }
              return false;
            },
          }),
        }),
      ];
    },
  });
}

export function SlashMenu({
  field,
  state,
  onChoose,
  onHover,
  onClose,
}: {
  /** What is typed into while the list is open. */
  field: HTMLElement;
  state: SlashMenuState;
  onChoose: (item: BlockItem) => void;
  onHover: (index: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations('editor');
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  usePopupAria(field, listId, state.open && state.items.length > 0 ? `${listId}-${state.index}` : null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${state.index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [state.index]);

  if (!state.open || !state.rect) return null;
  const { rect } = state;

  return (
    <FloatingPanel anchor={() => rect} label={t('insertLabel')} role="presentation" width={380} passive onClose={onClose}>
      {state.items.length === 0 ? (
        <p className="px-4 py-3 text-muted-foreground">{t('slashNoResults', { query: state.query })}</p>
      ) : (
        <div ref={listRef} id={listId} role="listbox" aria-label={t('insertLabel')} className="pb-1.5">
          {state.items.map((item, index) => (
            <Fragment key={item.id}>
              {/* What was typed puts the closest first, so the groups no longer hold. */}
              {state.query === '' && item.group !== state.items[index - 1]?.group ? (
                <div role="presentation">
                  <MenuGroup>{t(`insertGroup_${item.group}`)}</MenuGroup>
                </div>
              ) : null}
              <div
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === state.index}
                data-index={index}
                className={cn(rowClass, 'min-h-10', index === state.index && 'bg-secondary shadow-[inset_3px_0_0_var(--color-foreground)]')}
                onMouseMove={() => index === state.index || onHover(index)}
                onMouseDown={(event) => {
                  // Keep the editor's selection where the slash was typed.
                  event.preventDefault();
                  onChoose(item);
                }}
              >
                <RowText icon={item.id} name={t(`insert_${item.id}`)} about={item.about ? t(`insertAbout_${item.id}`) : undefined} keys={item.typed} />
              </div>
            </Fragment>
          ))}
        </div>
      )}
    </FloatingPanel>
  );
}

/** The same list as a menu, for the button on the bar and the `+` beside a block. */
export function InsertMenu({ anchor, onChoose, onClose }: { anchor: Anchor; onChoose: (item: BlockItem) => void; onClose: () => void }) {
  const t = useTranslations('editor');
  return (
    <FloatingPanel anchor={anchor} label={t('insertLabel')} role="menu" width={380} onClose={onClose} className="pb-1.5">
      {BLOCK_GROUPS.map((group) => (
        <div key={group} role="group" aria-label={t(`insertGroup_${group}`)}>
          <MenuGroup>{t(`insertGroup_${group}`)}</MenuGroup>
          {BLOCK_ITEMS.filter((item) => item.group === group).map((item) => (
            <MenuRow
              key={item.id}
              icon={item.id}
              name={t(`insert_${item.id}`)}
              about={item.about ? t(`insertAbout_${item.id}`) : undefined}
              keys={item.typed}
              onChoose={() => onChoose(item)}
            />
          ))}
        </div>
      ))}
    </FloatingPanel>
  );
}
