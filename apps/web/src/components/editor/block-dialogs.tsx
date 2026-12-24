'use client';

import { checkMermaidSource, MERMAID_TEMPLATES } from '@clewwiki/content/mermaid';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { isAllowedLinkTarget } from './commands';
import { EditorDialog } from './editor-dialog';
import { MermaidPreview } from './mermaid-preview';
import { isAllowedImageSource } from './schema';
import { altFromFileName, UPLOADABLE_IMAGE_TYPES, uploadImage } from './upload-image';
import type { ImageUploadError } from './upload-image';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';

/* ------------------------------------------------------------------ */
/* Mermaid                                                             */
/* ------------------------------------------------------------------ */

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
      title={mode === 'insert' ? t('mermaidInsertTitle') : t('mermaidEditTitle')}
      description={t('mermaidDescription')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
          <Button size="sm" disabled={issues.length > 0} onClick={() => onSave(source)}>
            {mode === 'insert' ? t('mermaidInsert') : t('mermaidSave')}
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

/* ------------------------------------------------------------------ */
/* Link and image                                                      */
/* ------------------------------------------------------------------ */

export function LinkDialog({
  open,
  initialHref,
  onCancel,
  onSave,
}: {
  open: boolean;
  initialHref: string;
  onCancel: () => void;
  onSave: (href: string) => void;
}) {
  if (!open) return null;
  return <LinkDialogBody initialHref={initialHref} onCancel={onCancel} onSave={onSave} />;
}

function LinkDialogBody({
  initialHref,
  onCancel,
  onSave,
}: {
  initialHref: string;
  onCancel: () => void;
  onSave: (href: string) => void;
}) {
  const t = useTranslations('editor');
  const [href, setHref] = useState(initialHref);
  const valid = href.trim() === '' || isAllowedLinkTarget(href);

  const submit = () => {
    if (valid) onSave(href);
  };

  return (
    <EditorDialog
      open
      onClose={onCancel}
      title={t('linkTitle')}
      footer={
        <>
          {initialHref ? (
            <Button variant="ghost" size="sm" onClick={() => onSave('')}>
              {t('linkRemove')}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
          <Button size="sm" disabled={!valid || href.trim() === ''} onClick={submit}>
            {t('linkApply')}
          </Button>
        </>
      }
    >
      <Field label={t('linkUrl')} htmlFor="link-href" hint={valid ? t('linkHint') : undefined}>
        <Input
          id="link-href"
          value={href}
          autoFocus
          placeholder="https://"
          aria-invalid={!valid}
          onChange={(event) => setHref(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
        />
      </Field>
      {!valid ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t('linkInvalid')}
        </p>
      ) : null}
    </EditorDialog>
  );
}

export function ImageDialog({
  open,
  uploadEndpoint,
  onCancel,
  onSave,
}: {
  open: boolean;
  /** Where a chosen file is sent. Without it the dialog takes an address only. */
  uploadEndpoint?: string;
  onCancel: () => void;
  onSave: (image: { src: string; alt: string }) => void;
}) {
  if (!open) return null;
  return <ImageDialogBody uploadEndpoint={uploadEndpoint} onCancel={onCancel} onSave={onSave} />;
}

function ImageDialogBody({
  uploadEndpoint,
  onCancel,
  onSave,
}: {
  uploadEndpoint?: string;
  onCancel: () => void;
  onSave: (image: { src: string; alt: string }) => void;
}) {
  const t = useTranslations('editor');
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<ImageUploadError | null>(null);

  const upload = async (file: File | undefined) => {
    if (!file || !uploadEndpoint) return;
    setUploading(true);
    setUploadError(null);
    const result = await uploadImage(uploadEndpoint, file);
    setUploading(false);
    if (!result.ok) {
      setUploadError(result.error);
      return;
    }
    setSrc(result.url);
    setAlt((current) => (current.trim() === '' ? altFromFileName(file.name) : current));
  };
  const valid = src.trim() === '' || isAllowedImageSource(src);
  const ready = src.trim() !== '' && valid;

  return (
    <EditorDialog
      open
      onClose={onCancel}
      title={t('imageTitle')}
      description={uploadEndpoint ? t('imageUploadNote') : t('imageUploadsNote')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
          <Button
            size="sm"
            disabled={!ready || uploading}
            onClick={() => onSave({ src: src.trim(), alt: alt.trim() })}
          >
            {t('imageInsert')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {uploadEndpoint ? (
          <Field label={t('imageFile')} htmlFor="image-file" hint={t('imageFileHint')}>
            <input
              id="image-file"
              type="file"
              accept={UPLOADABLE_IMAGE_TYPES.join(',')}
              disabled={uploading}
              className="text-sm file:mr-3 file:file:border file:border-input file:bg-card file:px-3 file:py-1.5 file:text-sm"
              onChange={(event) => void upload(event.target.files?.[0])}
            />
          </Field>
        ) : null}
        {uploading ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('imageUploading')}
          </p>
        ) : null}
        {uploadError ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`imageUploadError_${uploadError}`)}
          </p>
        ) : null}
        <Field label={t('imageUrl')} htmlFor="image-src">
          <Input
            id="image-src"
            value={src}
            autoFocus
            placeholder="https://"
            aria-invalid={!valid}
            onChange={(event) => setSrc(event.target.value)}
          />
        </Field>
        {!valid ? (
          <p role="alert" className="text-sm text-destructive">
            {t('imageInvalid')}
          </p>
        ) : null}
        <Field label={t('imageAlt')} htmlFor="image-alt" hint={t('imageAltHint')}>
          <Input id="image-alt" value={alt} onChange={(event) => setAlt(event.target.value)} />
        </Field>
      </div>
    </EditorDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Verbatim Markdown                                                   */
/* ------------------------------------------------------------------ */

/** Edits a block the visual editor keeps as Markdown source. */
export function SourceDialog({
  open,
  initialSource,
  onCancel,
  onSave,
}: {
  open: boolean;
  initialSource: string;
  onCancel: () => void;
  onSave: (source: string) => void;
}) {
  if (!open) return null;
  return <SourceDialogBody initialSource={initialSource} onCancel={onCancel} onSave={onSave} />;
}

function SourceDialogBody({
  initialSource,
  onCancel,
  onSave,
}: {
  initialSource: string;
  onCancel: () => void;
  onSave: (source: string) => void;
}) {
  const t = useTranslations('editor');
  const [source, setSource] = useState(initialSource);
  return (
    <EditorDialog
      open
      size="lg"
      onClose={onCancel}
      title={t('rawBlockTitle')}
      description={t('rawBlockHint')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
          <Button size="sm" onClick={() => onSave(source)}>
            {t('rawBlockSave')}
          </Button>
        </>
      }
    >
      <Field label={t('rawBlockLabel')} htmlFor="raw-source">
        <textarea
          id="raw-source"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          spellCheck={false}
          className="min-h-64 w-full border border-input bg-card p-3 font-mono text-sm leading-relaxed"
        />
      </Field>
    </EditorDialog>
  );
}
