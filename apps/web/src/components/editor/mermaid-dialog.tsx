'use client';

import { checkMermaidSource, MERMAID_TEMPLATES } from '@clewwiki/content/mermaid';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { EditorDialog } from './editor-dialog';
import { MermaidPreview } from './mermaid-preview';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';

/**
 * Diagram source beside a live drawing of it, with a template per diagram
 * type to start from. The source is what gets stored: the template picker only
 * fills the text area.
 */
export function MermaidDialog({
  open,
  initialSource,
  mode,
  onCancel,
  onSave,
}: {
  open: boolean;
  initialSource: string | null;
  mode: 'insert' | 'edit';
  onCancel: () => void;
  onSave: (source: string) => void;
}) {
  if (!open) return null;
  return <MermaidDialogBody initialSource={initialSource} mode={mode} onCancel={onCancel} onSave={onSave} />;
}

function MermaidDialogBody({
  initialSource,
  mode,
  onCancel,
  onSave,
}: {
  initialSource: string | null;
  mode: 'insert' | 'edit';
  onCancel: () => void;
  onSave: (source: string) => void;
}) {
  const t = useTranslations('editor');
  const [source, setSource] = useState(initialSource ?? MERMAID_TEMPLATES[0]?.source ?? '');
  const [template, setTemplate] = useState(initialSource === null ? (MERMAID_TEMPLATES[0]?.id ?? '') : '');
  const issues = checkMermaidSource(source);

  // Somebody's own text is not thrown away by a menu: asked about right here.
  const [wanted, setWanted] = useState<string | null>(null);

  const chooseTemplate = (id: string, agreed = false) => {
    const chosen = MERMAID_TEMPLATES.find((candidate) => candidate.id === id);
    if (!chosen) return;
    const untouched =
      source.trim() === '' || MERMAID_TEMPLATES.some((candidate) => candidate.source === source);
    if (!untouched && !agreed) {
      setWanted(id);
      return;
    }
    setWanted(null);
    setTemplate(id);
    setSource(chosen.source);
  };

  return (
    <EditorDialog
      open
      size="lg"
      onClose={onCancel}
      changed={source !== (initialSource ?? MERMAID_TEMPLATES[0]?.source ?? '') && !MERMAID_TEMPLATES.some((entry) => entry.source === source)}
      title={mode === 'insert' ? t('mermaidInsertTitle') : t('mermaidEditTitle')}
      description={t('mermaidDescription')}
      footer={
        <>
          <Button size="sm" disabled={issues.length > 0} onClick={() => onSave(source)}>
            {mode === 'insert' ? t('mermaidInsert') : t('mermaidSave')}
          </Button>
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <Field label={t('mermaidTemplate')} htmlFor="mermaid-template">
            <Select id="mermaid-template" value={template} onChange={(event) => chooseTemplate(event.target.value)}>
              <option value="" disabled>
                {t('mermaidTemplateChoose')}
              </option>
              {MERMAID_TEMPLATES.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {t(`mermaidTemplate_${candidate.id.replace('-', '_')}`)}
                </option>
              ))}
            </Select>
          </Field>
          {wanted === null ? null : (
            <div role="alert" className="grid justify-items-start gap-2 bg-muted p-4 text-sm">
              <p>{t('mermaidReplaceConfirm')}</p>
              <span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => chooseTemplate(wanted, true)}>
                  {t('mermaidReplace')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setWanted(null)}>
                  {t('dialogCancel')}
                </Button>
              </span>
            </div>
          )}
          <Field label={t('mermaidSource')} htmlFor="mermaid-source">
            <textarea
              id="mermaid-source"
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                setTemplate('');
              }}
              spellCheck={false}
              aria-invalid={issues.length > 0}
              className="field min-h-80 w-full p-3 font-mono text-sm leading-relaxed"
            />
          </Field>
          {issues.length > 0 ? (
            <p role="alert" className="text-sm text-destructive">
              {issues[0]?.message}
            </p>
          ) : null}
        </div>
        <div className="grid content-start gap-2">
          <p className="text-sm font-medium">{t('mermaidPreview')}</p>
          <div className="min-h-40 border border-border p-3">
            <MermaidPreview
              source={source}
              labels={{
                rendering: t('mermaidRendering'),
                failed: (message) => t('mermaidFailed', { message }),
              }}
            />
          </div>
        </div>
      </div>
    </EditorDialog>
  );
}
