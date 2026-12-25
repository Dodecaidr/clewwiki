'use client';

import { checkMermaidSource } from '@clewwiki/content/mermaid';
import type { NodeViewRenderer } from '@tiptap/core';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

import { ChartPreview } from './chart-preview';
import { MermaidPreview } from './mermaid-preview';
import { cn } from '@/lib/utils';

/**
 * How a block asks the editor to open its dialog. The dialogs live beside the
 * editor rather than inside the block, so they are rendered once and outside
 * the editable area.
 */
export interface EditorUi {
  editMermaid: (source: string, save: (source: string) => void) => void;
  editChart: (source: string, save: (source: string) => void) => void;
  /** One step back returns the block. */
  deleted: () => void;
}

export const EditorUiContext = createContext<EditorUi | null>(null);

function useEditorUi(): EditorUi {
  const ui = useContext(EditorUiContext);
  if (!ui) throw new Error('Editor blocks must be rendered inside the visual editor');
  return ui;
}

const frameButton = 'inline-flex h-9 cursor-pointer items-center px-2.5 underline-offset-4 hover:underline max-sm:h-11';

function BlockFrame({
  label,
  selected,
  invalid,
  onEdit,
  onDelete,
  children,
}: {
  label: string;
  selected: boolean;
  invalid?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('editor');
  return (
    <NodeViewWrapper
      className={cn('border-t-2 border-foreground', selected && 'outline-2 outline-offset-4 outline-foreground', invalid && 'border-destructive')}
      data-drag-handle=""
    >
      <div contentEditable={false} className="flex min-h-9 items-center justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="-mr-2.5 flex">
          {onEdit ? (
            <button type="button" className={frameButton} onClick={onEdit}>
              {t('blockEdit')}
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" className={frameButton} onClick={onDelete}>
              {t('blockDelete')}
            </button>
          ) : null}
        </span>
      </div>
      <div contentEditable={false} className="pt-1 pb-2" onDoubleClick={onEdit}>
        {children}
      </div>
    </NodeViewWrapper>
  );
}

export function MermaidBlockView({ editor, node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const t = useTranslations('editor');
  const ui = useEditorUi();
  const source = String(node.attrs.source ?? '');
  const issues = checkMermaidSource(source);
  return (
    <BlockFrame
      label={t('insert_mermaid')}
      selected={selected}
      invalid={issues.length > 0}
      onDelete={editor.isEditable ? () => (deleteNode(), ui.deleted()) : undefined}
      onEdit={editor.isEditable ? () => ui.editMermaid(source, (next) => updateAttributes({ source: next })) : undefined}
    >
      {issues.length > 0 ? (
        <p role="alert" className="text-sm text-destructive">
          {issues[0]?.message}
        </p>
      ) : (
        <MermaidPreview source={source} labels={{ rendering: t('mermaidRendering'), failed: (message) => t('mermaidFailed', { message }) }} />
      )}
    </BlockFrame>
  );
}

export function ChartBlockView({ editor, node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const t = useTranslations('editor');
  const ui = useEditorUi();
  const source = String(node.attrs.source ?? '');
  return (
    <BlockFrame
      label={t('insert_chart')}
      selected={selected}
      onDelete={editor.isEditable ? () => (deleteNode(), ui.deleted()) : undefined}
      onEdit={editor.isEditable ? () => ui.editChart(source, (next) => updateAttributes({ source: next })) : undefined}
    >
      <ChartPreview source={source} invalidLabel={t('chartErrors')} />
    </BlockFrame>
  );
}

/** A piece of the page this editor has no picture of: written where it stands, kept to the letter. */
export function RawBlockView({ editor, node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const t = useTranslations('editor');
  const ui = useEditorUi();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const source = String(node.attrs.source ?? '');
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [source]);
  return (
    <BlockFrame label={t('rawBlockLabel')} selected={selected} onDelete={editor.isEditable ? () => (deleteNode(), ui.deleted()) : undefined}>
      <textarea
        ref={field}
        aria-label={t('rawBlockLabel')}
        aria-describedby={id}
        value={source}
        readOnly={!editor.isEditable}
        spellCheck={false}
        rows={1}
        onChange={(event) => updateAttributes({ source: event.target.value })}
        className="field max-h-96 w-full resize-none overflow-y-auto p-3 font-mono text-sm leading-relaxed"
      />
      <p id={id} className="pt-1.5 text-sm text-muted-foreground">
        {t('rawBlockHint')}
      </p>
    </BlockFrame>
  );
}

export function RawInlineView({ node, selected }: ReactNodeViewProps) {
  const t = useTranslations('editor');
  return (
    <NodeViewWrapper as="span" title={t('rawInlineTitle')} className={cn('border border-dashed border-border bg-muted px-1 font-mono text-[0.85em]', selected && 'border-foreground')}>
      {String(node.attrs.source ?? '')}
    </NodeViewWrapper>
  );
}

/** A picture with the line under it, as the page will show them. */
export const imageView: NodeViewRenderer = ({ node }) => {
  const dom = document.createElement('span');
  dom.className = 'editor-image';
  const image = document.createElement('img');
  const caption = document.createElement('span');
  caption.className = 'editor-image-caption';
  dom.append(image, caption);
  const draw = (attrs: Record<string, unknown>): void => {
    const src = String(attrs.src ?? '');
    if (image.getAttribute('src') !== src) image.src = src;
    image.alt = String(attrs.alt ?? '');
    caption.textContent = String(attrs.title ?? '');
  };
  draw(node.attrs);
  return {
    dom,
    update: (next) => {
      if (next.type.name !== 'image') return false;
      draw(next.attrs);
      return true;
    },
    ignoreMutation: () => true,
  };
};
