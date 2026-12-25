'use client';

import type { CalloutKind } from '@clewwiki/content/callouts';
import { Extension } from '@tiptap/core';
import type { Editor, JSONContent, Range } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import type { Slice } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefObject } from 'react';

import { AttachDialog } from './attach-dialog';
import { filterBlockItems } from './block-items';
import type { BlockItem, BlockItemActions } from './block-items';
import { ChartDialog } from './chart-dialog';
import { createCursorExtension } from './collab/cursors';
import { COLLAB_FIELD } from './collab/initial-state';
import type { SessionProvider } from './collab/provider';
import { addLineBelow, blockAt, copyBlock, insertChart, insertMermaid, moveHere, setLink } from './commands';
import { Find } from './find';
import { EditorIcon } from './editor-icons';
import { FindBar } from './find-bar';
import type { Anchor } from './floating-panel';
import { createHints, isEmptyPage } from './hints';
import { MentionMarks } from './mention-marks';
import { LinkPanel } from './link-panel';
import { bindDocument, parseMarkdown, serializeDocument, serializeNodes } from './markdown-bridge';
import type { ParsedMarkdown } from './markdown-bridge';
import { createMentionSuggestion, MentionMenu, MentionMenuStore } from './mention-menu';
import { MermaidDialog } from './mermaid-dialog';
import { ChartBlockView, EditorUiContext, imageView, MermaidBlockView, RawBlockView, RawInlineView } from './node-views';
import type { EditorUi } from './node-views';
import { useNotices } from './notices';
import type { Notices } from './notices';
import { Outline } from './outline';
import { EditorOverlay } from './overlay';
import { cleanPastedHtml, htmlForCell, looksLikeMarkdown, tableFromTabs } from './paste';
import type { PasteLoss } from './paste';
import { createEditorExtensions } from './schema';
import { CLOSED_SLASH_MENU, createSlashCommand, InsertMenu, SlashMenu } from './slash-menu';
import type { SlashMenuState } from './slash-menu';
import { applyTemplate, TEMPLATES } from './templates';
import type { TemplateId } from './templates';
import { Toolbar } from './toolbar';
import { filesOf, isUploadableImage, startUpload } from './uploads';

/**
 * The visual editor: a word-processor surface over a Markdown page.
 *
 * It is handed Markdown and gives Markdown back — the document in between is
 * a working copy. On open it checks that it can hand the page back byte for
 * byte; when it cannot, it says so through `onUnsafe` and the page is edited
 * as Markdown instead of being silently reformatted.
 */

export interface VisualEditorHandle {
  getMarkdown: () => string;
  /** Inserts Markdown at the cursor, as structure rather than text. */
  insertMarkdown: (markdown: string) => boolean;
  /**
   * Makes the page say this Markdown, as one edit that can be undone. False
   * when it could not be handed back exactly as written.
   */
  setMarkdown: (markdown: string) => boolean;
  run: (command: 'redo' | 'strike' | 'code') => void;
  focus: () => void;
}

/** Where the page stands, for what is uploaded to it and linked from it. */
export interface EditorPlace {
  spaceKey: string;
  pageId?: string;
  parentId: string | null;
  kind: 'technical' | 'human';
}

export interface VisualEditorProps {
  markdown: string;
  handleRef: RefObject<VisualEditorHandle | null>;
  /** Called, debounced, with the page as Markdown after each edit. */
  onChange: (markdown: string) => void;
  /** Called on open when the page cannot be kept byte for byte. */
  onUnsafe: () => void;
  onReady: () => void;
  ariaLabel: string;
  describedBy?: string;
  /**
   * A live session to edit in. The document then comes from the session and not
   * from `markdown`, and `parsed` — the saved page bound to itself — is what
   * unchanged blocks are written back from. It changes whenever anybody saves.
   */
  session?: { provider: SessionProvider; parsed: ParsedMarkdown; editable: boolean };
  /** The elements among the bars that the tools and the search are drawn into. */
  toolbarSlot: HTMLElement | null;
  /** On a phone the tools stand at the bottom of the window and need no place. */
  docked: boolean;
  findSlot: HTMLElement | null;
  finding: boolean;
  onFinding: (open: boolean) => void;
  onImport: () => void;
  onHelp: () => void;
  /** Without it nothing can be uploaded, and pasted and dropped files are ignored. */
  place?: EditorPlace;
  /** How many files are on their way to the server. */
  onUploading?: (count: number) => void;
  /** Offers something to start from while the page is empty. */
  templates: boolean;
}

type AttachTarget = { kind: 'image' | 'file'; replace: number | null };

type DialogState =
  | { kind: 'none' }
  | { kind: 'link'; href: string; typed: boolean }
  | { kind: 'attach'; target: AttachTarget }
  | { kind: 'mermaid'; source: string | null; save: (source: string) => void }
  | { kind: 'chart'; source: string | null; save: (source: string) => void };

/** What the plugins, made once with the editor, reach in the component of the moment. */
interface Hooks extends BlockItemActions {
  onChange: (markdown: string) => void;
  onUnsafe: () => void;
  onReady: () => void;
  setSlash: (state: SlashMenuState) => void;
  labelOf: (item: BlockItem) => string;
  openLink: (typed: boolean) => void;
  upload: (files: File[], position?: number) => boolean;
  lost: (losses: PasteLoss[]) => void;
  lineHint: () => string;
}

const nothing = (): void => undefined;

/**
 * The editor's plumbing between ProseMirror plugins and React state.
 *
 * Plugins are created once, with the editor; the React callbacks they reach
 * change on every render. The controller is the one long-lived object both
 * sides hold: React connects its latest callbacks after each render, and the
 * plugins call through it when a key is pressed or a menu item chosen.
 */
class EditorController {
  editor: Editor | null = null;
  readonly mentions = new MentionMenuStore();
  slash: SlashMenuState = CLOSED_SLASH_MENU;
  hooks: Hooks = {
    onChange: nothing,
    onUnsafe: nothing,
    onReady: nothing,
    setSlash: nothing,
    labelOf: (item) => item.id,
    openImage: nothing,
    openFile: nothing,
    openPageLink: nothing,
    openMermaid: nothing,
    openChart: nothing,
    openLink: nothing,
    upload: () => false,
    lost: nothing,
    lineHint: () => '',
  };
  private losses = new Set<PasteLoss>();
  private changeTimer: ReturnType<typeof setTimeout> | undefined;

  connect(hooks: Hooks): void {
    this.hooks = hooks;
  }

  attach(editor: Editor | null): void {
    this.editor = editor;
  }

  updateSlash = (next: SlashMenuState | ((previous: SlashMenuState) => SlashMenuState)): void => {
    this.slash = typeof next === 'function' ? next(this.slash) : next;
    this.hooks.setSlash(this.slash);
  };

  chooseBlock = (editor: Editor, range: Range, item: BlockItem): void => {
    editor.chain().focus().deleteRange(range).run();
    this.updateSlash(CLOSED_SLASH_MENU);
    item.run(editor, this.hooks, true);
  };

  created(parsed: ParsedMarkdown, markdown: string, editor: Editor, shared: boolean): void {
    if (!shared) {
      const current = editor.getJSON();
      const bound = bindDocument(parsed, current);
      if (!bound || serializeDocument(current, parsed) !== markdown) {
        this.hooks.onUnsafe();
        return;
      }
    }
    // The shared document may already differ from the saved page — that is
    // what other people's edits are — so there is nothing to compare it with.
    // Whether this page can be kept byte for byte was settled from the page
    // itself before the session was offered at all.
    this.hooks.onReady();
  }

  updated(parsed: { current: ParsedMarkdown }, editor: Editor): void {
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => {
      this.hooks.onChange(serializeDocument(editor.getJSON(), parsed.current));
    }, 250);
  }

  dispose(): void {
    clearTimeout(this.changeTimer);
  }

  createExtensions(calloutLabels: Partial<Record<CalloutKind, string>>, provider?: SessionProvider) {
    const block = (): number | null => {
      const { editor } = this;
      return editor ? (blockAt(editor.state.doc, editor.state.selection.from)?.pos ?? null) : null;
    };
    return [
      ...(provider
        ? [Collaboration.configure({ document: provider.doc, field: COLLAB_FIELD }), createCursorExtension(provider)]
        : []),
      ...createEditorExtensions({
        history: provider === undefined,
        mermaidBlock: ReactNodeViewRenderer(MermaidBlockView),
        chartBlock: ReactNodeViewRenderer(ChartBlockView),
        // What is typed into its own field is that field's business.
        rawBlock: ReactNodeViewRenderer(RawBlockView, { stopEvent: ({ event }) => event.target instanceof HTMLTextAreaElement }),
        rawInline: ReactNodeViewRenderer(RawInlineView),
        image: imageView,
        calloutLabels,
      }),
      createSlashCommand({
        items: (query) => filterBlockItems(query, (item) => this.hooks.labelOf(item)),
        update: this.updateSlash,
        current: () => this.slash,
        choose: this.chooseBlock,
      }),
      createMentionSuggestion(this.mentions),
      Find,
      MentionMarks,
      createHints(() => this.hooks.lineHint()),
      Extension.create({
        name: 'editorKeys',
        priority: 1000,
        addKeyboardShortcuts: () => ({
          'Mod-k': () => {
            this.hooks.openLink(false);
            return true;
          },
          'Alt-ArrowUp': () => this.editor !== null && (moveHere(this.editor, -1), true),
          'Alt-ArrowDown': () => this.editor !== null && (moveHere(this.editor, 1), true),
          'Mod-Shift-d': () => {
            const pos = block();
            return this.editor !== null && pos !== null && (copyBlock(this.editor, pos), true);
          },
        }),
      }),
    ];
  }

  /** The second `[` of `[[` asks which page. */
  typed(view: EditorView, from: number, to: number, text: string): boolean {
    if (text !== '[' || from !== to) return false;
    const { $from } = view.state.selection;
    if ($from.parent.type.spec.code || view.state.doc.textBetween(Math.max(0, from - 1), from, '\n', '\ufffc') !== '[') return false;
    view.dispatch(view.state.tr.delete(from - 1, from));
    this.hooks.openLink(true);
    return true;
  }

  /** Markdown pasted as plain text keeps its structure. */
  pasteMarkdown(text: string): boolean {
    const { editor } = this;
    if (!editor) return false;
    const pasted = parseMarkdown(text).doc.content ?? [];
    // A line of prose goes into the line, not under it.
    const only = pasted.length === 1 && pasted[0]!.type === 'paragraph' ? pasted[0]!.content : undefined;
    return editor.chain().focus().insertContent((only ?? pasted) as JSONContent[]).run();
  }

  /** Text of several lines pasted into a cell stays in it, line under line. */
  pasteLines(text: string): boolean {
    const { editor } = this;
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter((line) => line !== '');
    if (!editor || lines.length < 2) return editor !== null && looksLikeMarkdown(text) && this.pasteMarkdown(text);
    if (lines.every((line) => /^\|.*\|$/.test(line)) && looksLikeMarkdown(text)) return this.pasteMarkdown(text);
    const content = lines.flatMap((line, index): JSONContent[] => {
      const words = line.replace(/^(?:#{1,6}|>)\s+/, '').replace(/^[-*+]\s+/, '• ');
      const [parsed, ...more] = parseMarkdown(words).doc.content ?? [];
      const inline = parsed?.type === 'paragraph' && more.length === 0 ? (parsed.content ?? []) : [{ type: 'text', text: words }];
      return index > 0 ? [{ type: 'hardBreak' }, ...inline] : inline;
    });
    return editor.chain().focus().insertContent(content).run();
  }

  /** Several plain lines pasted into a list are so many items of it. */
  pasteItems(text: string): boolean {
    const { editor } = this;
    const item = editor?.isActive('taskItem') ? 'taskItem' : editor?.isActive('listItem') ? 'listItem' : null;
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter((line) => line !== '');
    if (!editor || !item || lines.length < 2) return false;
    let chain = editor.chain().focus();
    lines.forEach((line, index) => {
      if (index > 0) chain = chain.splitListItem(item);
      chain = chain.insertContent({ type: 'text', text: line });
    });
    return chain.run();
  }

  cleanHtml = (html: string): string => {
    this.losses.clear();
    const clean = cleanPastedHtml(html, (loss) => this.losses.add(loss));
    // Said once the paste is in the text, so that taking it back is one step.
    if (this.losses.size > 0) setTimeout(() => this.hooks.lost([...this.losses]));
    return clean;
  };

  paste(view: EditorView, event: ClipboardEvent): boolean {
    const html = event.clipboardData?.getData('text/html') ?? '';
    const text = event.clipboardData?.getData('text/plain') ?? '';
    // A screenshot, or a picture copied out of another program: files and no
    // text. Copied text that merely comes with a rendering of itself is text.
    const files = filesOf(event.clipboardData);
    if (files.length > 0 && text.trim() === '') return this.hooks.upload(files);
    const { selection } = view.state;
    if (selection.$from.parent.type.spec.code) return false;
    // A cell has room for lines and nothing else; blocks would push its neighbours out.
    const inCell = selection instanceof TextSelection && this.editor?.isActive('table') === true;
    if (html.trim() !== '') {
      if (!inCell) return false;
      this.losses.clear();
      const lines = htmlForCell(html, (loss) => this.losses.add(loss));
      if (lines === null) return false;
      const lost = [...this.losses];
      // The first item of a list starts a line of its own.
      const inLine = lost.includes('cellLists') && selection.$from.parentOffset > 0;
      const done = view.pasteHTML(inLine ? lines.replace('<p>', '<p><br>') : lines);
      if (lost.length > 0) setTimeout(() => this.hooks.lost(lost));
      return done;
    }
    const table = tableFromTabs(text);
    if (table !== null) return view.pasteHTML(table);
    if (inCell) return this.pasteLines(text);
    if (looksLikeMarkdown(text)) return this.pasteMarkdown(text);
    return this.pasteItems(text);
  }
}

/** Several blocks copied as text are copied as the Markdown they are; words are copied as words. */
function copiedText(slice: Slice): string {
  const { content } = slice;
  if (content.childCount === 1 && content.firstChild!.isTextblock) return content.textBetween(0, content.size, '\n');
  try {
    return serializeNodes((content.toJSON() ?? []) as JSONContent[], parseMarkdown('').style);
  } catch {
    return content.textBetween(0, content.size, '\n\n');
  }
}

/** Says that something is gone, with the way back, until the next edit makes that way lead elsewhere. */
function undoable(editor: Editor, notices: Notices, text: string, undo: string, options: { id?: string; stays?: boolean } = {}): void {
  const id = options.id ?? 'undo';
  const stop = () => {
    editor.off('update', stop);
    notices.drop(id);
  };
  editor.on('update', stop);
  notices.show({ id, text, stays: options.stays, actions: [{ label: undo, run: () => editor.chain().focus().undo().run() }] });
}

export default function VisualEditor({
  markdown,
  handleRef,
  onChange,
  onUnsafe,
  onReady,
  ariaLabel,
  describedBy,
  session,
  toolbarSlot,
  docked,
  findSlot,
  finding,
  onFinding,
  onImport,
  onHelp,
  place,
  onUploading,
  templates,
}: VisualEditorProps) {
  const t = useTranslations('editor');
  const tc = useTranslations('content');
  const notices = useNotices();
  const frame = useRef<HTMLDivElement>(null);
  const [ownParsed] = useState<ParsedMarkdown>(() => session?.parsed ?? parseMarkdown(markdown));
  // In a session the base moves under the editor each time somebody saves.
  const parsedRef = useRef(ownParsed);
  useEffect(() => {
    if (session) parsedRef.current = session.parsed;
  }, [session]);
  const [provider] = useState(() => session?.provider);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [below, setBelow] = useState<{ anchor: Anchor; pos: number } | null>(null);
  const [slash, setSlash] = useState<SlashMenuState>(CLOSED_SLASH_MENU);
  const [controller] = useState(() => new EditorController());
  const [extensions] = useState(() =>
    controller.createExtensions(
      {
        NOTE: tc('calloutNote'),
        TIP: tc('calloutTip'),
        IMPORTANT: tc('calloutImportant'),
        WARNING: tc('calloutWarning'),
        CAUTION: tc('calloutCaution'),
      },
      provider,
    ),
  );
  const running = useRef(0);

  const editor = useEditor({
    extensions,
    // A shared document is filled by the session, never from here: setting
    // content as well would type the page into it a second time.
    ...(provider ? {} : { content: ownParsed.doc }),
    editable: session?.editable ?? true,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'markdown-body visual-editor-body',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        spellcheck: 'true',
      },
      transformPastedHTML: controller.cleanHtml,
      clipboardTextSerializer: copiedText,
      handleTextInput: (view, from, to, text) => controller.typed(view, from, to, text),
      handlePaste: (view, event) => controller.paste(view, event),
      handleDrop: (view, event, _slice, moved) => {
        // `moved` is a drag inside the document, which is the editor's own business.
        const files = moved ? [] : filesOf(event.dataTransfer);
        if (files.length === 0) return false;
        return controller.hooks.upload(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
      },
    },
    onCreate: ({ editor: created }) => controller.created(parsedRef.current, markdown, created, provider !== undefined),
    onUpdate: ({ editor: updated }) => controller.updated(parsedRef, updated),
  });

  const send = (kind: 'image' | 'file', file: File, at: { pos: number; replace: boolean }) => {
    if (!editor || !place) return;
    const id = `upload-${file.name}-${file.size}-${file.lastModified}`;
    // The text goes on being written meanwhile, by others as well.
    const follow = ({ transaction }: { transaction: { mapping: { map: (pos: number) => number } } }) => {
      at.pos = transaction.mapping.map(at.pos);
    };
    editor.on('transaction', follow);
    const upload = startUpload(place, kind, file, (percent) => told(percent));
    const told = (percent: number) =>
      notices.show({ id, stays: true, text: t('uploading', { name: file.name, percent }), actions: [{ label: t('uploadCancel'), run: upload.cancel }] });
    told(0);
    onUploading?.((running.current += 1));
    void upload.done.then((result) => {
      onUploading?.((running.current -= 1));
      editor.off('transaction', follow);
      if (editor.isDestroyed) return;
      if (!result.ok) {
        if (result.error === 'cancelled') notices.drop(id);
        else {
          const why = t(kind === 'file' && result.error === 'type' ? 'uploadError_generic' : `uploadError_${result.error}`);
          notices.show({
            id,
            bad: true,
            stays: true,
            text: `${file.name}: ${why}`,
            actions: result.error === 'type' || result.error === 'tooLarge' ? [] : [{ label: t('uploadRetry'), run: () => send(kind, file, at) }],
          });
        }
        return;
      }
      notices.drop(id);
      put(kind, result.url, file.name, at);
    });
  };

  const put = (kind: 'image' | 'file', url: string, name: string, at: { pos: number; replace: boolean }) => {
    if (!editor) return;
    if (at.replace) {
      const node = editor.state.doc.nodeAt(at.pos);
      if (node?.type.name === 'image') {
        const tr = editor.state.tr.setNodeMarkup(at.pos, undefined, { ...node.attrs, src: url });
        editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at.pos)));
        return;
      }
    }
    const where = Math.min(at.pos, editor.state.doc.content.size);
    const content: JSONContent =
      kind === 'image'
        ? { type: 'image', attrs: { src: url, alt: '' } }
        : { type: 'text', text: name, marks: [{ type: 'link', attrs: { href: url } }] };
    editor.chain().insertContentAt(where, content).run();
  };

  const uploadFiles = (files: File[], position?: number, replace = false): boolean => {
    // Handled even with nowhere to upload to: the alternative is the browser
    // navigating away from a half-written page to show the dropped file.
    if (!editor || !place || !editor.isEditable) return true;
    for (const file of files) {
      send(file.type.startsWith('image/') && (replace || isUploadableImage(file)) ? 'image' : 'file', file, { pos: position ?? editor.state.selection.from, replace });
      if (replace) break;
    }
    return true;
  };

  const insertItem = (item: BlockItem, under?: number) => {
    if (!editor) return;
    if (under !== undefined) addLineBelow(editor, under);
    item.run(editor, controller.hooks, false);
  };

  // After every render: the editor's own code is given what this one closed over.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = () => controller.editor;
    controller.connect({
      onChange,
      onUnsafe,
      onReady,
      setSlash,
      labelOf: (item) => t(`insert_${item.id}`),
      lineHint: () => t('lineHint'),
      openLink: (typed) => {
        const current = at();
        if (!current?.isEditable) return;
        setDialog({ kind: 'link', href: typed ? '' : String(current.getAttributes('link').href ?? ''), typed });
      },
      openPageLink: () => setDialog({ kind: 'link', href: '', typed: false }),
      openImage: () => setDialog({ kind: 'attach', target: { kind: 'image', replace: null } }),
      openFile: () => setDialog({ kind: 'attach', target: { kind: 'file', replace: null } }),
      openMermaid: () => setDialog({ kind: 'mermaid', source: null, save: (source) => at() && insertMermaid(at()!, source) }),
      openChart: () => setDialog({ kind: 'chart', source: null, save: (source) => at() && insertChart(at()!, source) }),
      upload: uploadFiles,
      lost: (losses) => {
        const current = at();
        if (current) undoable(current, notices, losses.map((loss) => t(`pasteLost_${loss}`)).join(' '), t('pasteUndo'), { id: 'paste', stays: true });
      },
    });
  });

  useEffect(() => {
    controller.attach(editor);
    handleRef.current = editor
      ? {
          getMarkdown: () => serializeDocument(editor.getJSON(), parsedRef.current),
          run: (command) => {
            const chain = editor.chain().focus();
            (command === 'redo' ? chain.redo() : command === 'strike' ? chain.toggleStrike() : chain.toggleCode()).run();
          },
          focus: () => editor.commands.focus(undefined, { scrollIntoView: false }),
          insertMarkdown: (text: string) => controller.pasteMarkdown(text),
          setMarkdown: (text: string) => {
            if (serializeDocument(editor.getJSON(), parsedRef.current) === text) return true;
            const parsed = parseMarkdown(text);
            const { doc, schema, tr } = editor.state;
            const next = schema.nodeFromJSON(parsed.doc.content?.length ? parsed.doc : { type: 'doc', content: [{ type: 'paragraph' }] });
            next.check();
            // Only what differs is replaced, so that the caret and other people's stay where they are.
            const start = doc.content.findDiffStart(next.content);
            const end = doc.content.findDiffEnd(next.content);
            if (start !== null && end) {
              let first = 0;
              let from = 0;
              while (first < doc.childCount && first < next.childCount && doc.child(first).eq(next.child(first))) from += doc.child(first++).nodeSize;
              let last = 0;
              let size = 0;
              while (
                last < doc.childCount - first &&
                last < next.childCount - first &&
                doc.child(doc.childCount - 1 - last).eq(next.child(next.childCount - 1 - last))
              ) {
                size += doc.child(doc.childCount - 1 - last).nodeSize;
                last += 1;
              }
              tr.replaceWith(from, doc.content.size - size, next.content.cut(from, next.content.size - size));
              editor.view.dispatch(tr);
            }
            if (provider) return true;
            const current = editor.getJSON();
            parsedRef.current = parsed;
            return bindDocument(parsed, current) && serializeDocument(current, parsed) === text;
          },
        }
      : null;
    return () => {
      controller.dispose();
      handleRef.current = null;
    };
  }, [controller, editor, handleRef, provider]);

  // A paused session is read-only: what is typed into it could not be sent.
  const editable = session?.editable ?? true;
  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  const ui = useMemo<EditorUi>(
    () => ({
      editMermaid: (source, save) => setDialog({ kind: 'mermaid', source, save }),
      editChart: (source, save) => setDialog({ kind: 'chart', source, save }),
      deleted: () => {
        const current = controller.editor;
        // After the block's own edit, which would take the line away again.
        if (current) setTimeout(() => undoable(current, notices, t('blockDeleted'), t('undo')));
      },
    }),
    [controller, notices, t],
  );

  const close = () => {
    setDialog({ kind: 'none' });
    editor?.commands.focus(undefined, { scrollIntoView: false });
  };

  if (!editor) {
    return <p className="text-muted-foreground">{t('loadingEditor')}</p>;
  }

  const gone = (text: string) => undoable(editor, notices, text, t('undo'));
  const atCaret: Anchor = () => {
    const { from, to } = editor.state.selection;
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    return new DOMRect(start.left, start.top, 1, Math.max(end.bottom, start.bottom) - start.top);
  };

  const toolbar = (
    <Toolbar
      editor={editor}
      onInsert={insertItem}
      onLink={() => controller.hooks.openLink(false)}
      onImport={onImport}
      onFind={() => onFinding(true)}
      onHelp={onHelp}
      onUndoable={gone}
    />
  );

  return (
    <EditorUiContext.Provider value={ui}>
      {docked ? toolbar : toolbarSlot ? createPortal(toolbar, toolbarSlot) : null}
      {findSlot && finding
        ? createPortal(<FindBar editor={editor} onClose={() => onFinding(false)} onReplaced={(count) => gone(t('replaced', { count }))} />, findSlot)
        : null}

      <div className="editor-grid">
        <Outline editor={editor} />
        <div ref={frame} className="editor-frame">
          <EditorContent editor={editor} />
          {editable ? (
            <EmptyPage
              editor={editor}
              templates={templates}
              onTemplate={(id) => {
                applyTemplate(editor, id, (template, part, what) => t(`template_${template}_${part}_${what}` as 'template_howto_0_hint'));
                undoable(editor, notices, t('templateDone', { name: t(`template_${id}`) }), t('templateDrop'), { stays: true });
              }}
            />
          ) : null}
          <EditorOverlay
            editor={editor}
            frame={frame}
            onInsertBelow={(anchor, pos) => setBelow({ anchor, pos })}
            onLink={() => controller.hooks.openLink(false)}
            onReplaceImage={(pos) => setDialog({ kind: 'attach', target: { kind: 'image', replace: pos } })}
            onUndoable={gone}
          />
        </div>
      </div>

      <MentionMenu store={controller.mentions} />
      <SlashMenu
        field={editor.view.dom}
        state={slash}
        onHover={(index) => controller.updateSlash((previous) => ({ ...previous, index }))}
        onClose={() => controller.updateSlash(CLOSED_SLASH_MENU)}
        onChoose={(item) => {
          const { range } = controller.slash;
          if (range) controller.chooseBlock(editor, range, item);
        }}
      />
      {below ? (
        <InsertMenu
          anchor={below.anchor}
          onClose={() => {
            setBelow(null);
            editor.commands.focus(undefined, { scrollIntoView: false });
          }}
          onChoose={(item) => {
            setBelow(null);
            insertItem(item, below.pos);
          }}
        />
      ) : null}

      {dialog.kind === 'link' ? (
        <LinkPanel
          anchor={atCaret}
          initialHref={dialog.href}
          place={place ? { spaceKey: place.spaceKey, parentId: place.parentId, kind: place.kind } : undefined}
          onClose={(typed) => {
            close();
            // The brackets were typed for this panel. What was looked for stays as
            // words; with nothing looked for, the brackets were meant as brackets.
            if (dialog.typed) editor.commands.insertContent({ type: 'text', text: typed || '[[' });
          }}
          onSave={(href, title) => {
            setDialog({ kind: 'none' });
            setLink(editor, href, title);
          }}
        />
      ) : null}
      {dialog.kind === 'attach' ? (
        <AttachDialog
          kind={dialog.target.kind}
          place={place}
          onCancel={close}
          onFiles={(files) => {
            const { kind, replace } = dialog.target;
            close();
            if (kind === 'file') for (const file of files) send('file', file, { pos: editor.state.selection.from, replace: false });
            else uploadFiles(files, replace ?? undefined, replace !== null);
          }}
          onChosen={(url, name) => {
            const { kind, replace } = dialog.target;
            close();
            put(kind, url, name, { pos: replace ?? editor.state.selection.from, replace: replace !== null });
          }}
        />
      ) : null}
      <MermaidDialog
        open={dialog.kind === 'mermaid'}
        mode={dialog.kind === 'mermaid' && dialog.source !== null ? 'edit' : 'insert'}
        initialSource={dialog.kind === 'mermaid' ? dialog.source : null}
        onCancel={close}
        onSave={(source) => {
          if (dialog.kind === 'mermaid') dialog.save(source);
          close();
        }}
      />
      <ChartDialog
        open={dialog.kind === 'chart'}
        mode={dialog.kind === 'chart' && dialog.source !== null ? 'edit' : 'insert'}
        initialSource={dialog.kind === 'chart' ? dialog.source : null}
        onCancel={close}
        onSave={(source) => {
          if (dialog.kind === 'chart') dialog.save(source);
          close();
        }}
      />
    </EditorUiContext.Provider>
  );
}

/** What stands in an empty page: where to write, and what to start from. Gone with the first letter. */
function EmptyPage({ editor, templates, onTemplate }: { editor: Editor; templates: boolean; onTemplate: (id: TemplateId) => void }) {
  const t = useTranslations('editor');
  const empty = useEditorState({ editor, selector: ({ editor: now }) => isEmptyPage(now.state.doc) });
  if (!empty) return null;
  return (
    <div className="editor-empty">
      <p aria-hidden className="pointer-events-none text-muted-foreground">
        {t.rich('emptyHint', { key: (chunks) => <span className="font-mono text-foreground">{chunks}</span> })}
      </p>
      {templates ? (
        <>
          <h2 className="mt-8 mb-2.5 text-sm font-semibold">{t('templatesTitle')}</h2>
          <ul className="@container max-w-[44rem] border-t border-foreground">
            {TEMPLATES.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onTemplate(id)}
                  className="grid min-h-13 w-full cursor-pointer grid-cols-[11rem_minmax(0,1fr)_1.25rem] items-center gap-x-4 border-b border-border py-2 text-left text-base hover:bg-secondary @max-[30rem]:grid-cols-[minmax(0,1fr)_1.25rem]"
                >
                  <strong>{t(`template_${id}`)}</strong>
                  <span className="text-muted-foreground @max-[30rem]:row-start-2">{t(`templateAbout_${id}`)}</span>
                  <EditorIcon name="right" className="@max-[30rem]:col-start-2 @max-[30rem]:row-span-2 @max-[30rem]:row-start-1" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
