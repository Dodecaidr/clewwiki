'use client';

import { Extension } from '@tiptap/core';
import type { Editor, Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { useId, useSyncExternalStore } from 'react';

import { loadMentionable, spaceOfPath } from '@/components/mentions/mentionable';
import { MentionList } from '@/components/mentions/mention-list';
import { typingPanel } from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { usePopupAria } from './use-popup-aria';
import { matchMentionable } from '@/lib/mentions/suggest';
import type { Mentionable } from '@/lib/mentions/suggest';

/**
 * Names after `@` in the visual editor. A name goes in as the plain text a
 * mention is, so the page is the same Markdown whichever tab it was typed in.
 */

interface MenuState {
  items: Mentionable[];
  index: number;
  rect: DOMRect;
  range: Range;
  editor: Editor;
}

export class MentionMenuStore {
  private state: MenuState | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  current = (): MenuState | null => this.state;
  set = (next: MenuState | null): void => {
    this.state = next;
    for (const listener of this.listeners) listener();
  };
  point = (index: number): void => {
    if (this.state) this.set({ ...this.state, index });
  };
  choose = (item: Mentionable): void => {
    const { state } = this;
    if (!state) return;
    this.set(null);
    state.editor.chain().focus().insertContentAt(state.range, { type: 'text', text: `${item.mention} ` }).run();
  };
}

export function createMentionSuggestion(store: MentionMenuStore) {
  return Extension.create({
    name: 'mentionSuggestion',
    // An open menu has the keys before a table or a list does.
    priority: 1100,
    addProseMirrorPlugins() {
      const { editor } = this;
      const show = (props: { items: Mentionable[]; range: Range; clientRect?: (() => DOMRect | null) | null }): void => {
        const rect = props.clientRect?.() ?? null;
        store.set(props.items.length === 0 || !rect ? null : { items: props.items, index: 0, rect, range: props.range, editor });
      };
      return [
        Suggestion<Mentionable, Mentionable>({
          editor,
          pluginKey: new PluginKey('mentionSuggestion'),
          char: '@',
          allowSpaces: true,
          allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
          items: async ({ query }) => {
            const space = spaceOfPath(window.location.pathname);
            return space === null ? [] : matchMentionable(await loadMentionable(space), query.replace(/^\[/, ''));
          },
          command: ({ props }) => store.choose(props),
          render: () => ({
            onStart: show,
            onUpdate: show,
            onExit: () => store.set(null),
            onKeyDown: ({ event }) => {
              const state = store.current();
              if (!state) return false;
              if (event.key === 'Escape') {
                store.set(null);
                return true;
              }
              const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
              if (step !== 0) {
                store.point((state.index + step + state.items.length) % state.items.length);
                return true;
              }
              const item = state.items[state.index];
              if ((event.key === 'Enter' || event.key === 'Tab') && item) {
                store.choose(item);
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

const NOTHING = (): null => null;

export function MentionMenu({ store }: { store: MentionMenuStore }) {
  const id = useId();
  const state = useSyncExternalStore(store.subscribe, store.current, NOTHING);
  usePopupAria(state?.editor.view.dom ?? null, id, state ? `${id}-${state.index}` : null);
  if (!state) return null;
  const height = 280;
  const top = state.rect.bottom + 6 + height > window.innerHeight ? state.rect.top - 6 : state.rect.bottom + 6;
  return (
    <div
      className={cn(typingPanel, 'fixed z-50 w-72 max-w-[calc(100vw-1rem)]')}
      style={{
        top,
        left: Math.max(8, Math.min(state.rect.left, window.innerWidth - 296)),
        transform: top < state.rect.top ? 'translateY(-100%)' : undefined,
      }}
    >
      <MentionList id={id} items={state.items} index={state.index} onChoose={store.choose} onHover={store.point} />
    </div>
  );
}
