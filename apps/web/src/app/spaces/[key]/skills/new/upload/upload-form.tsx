'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Alert, Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import type { SkillFinding } from '@/lib/skills/inspect';
import { spaceSkillHref } from '@/lib/spaces/urls';

import { SkillFindings } from '../../skill-findings';

interface Report {
  sha256: string;
  slug: string;
  name: string;
  description: string;
  version: string | null;
  files: Array<{ path: string; size: number }>;
  findings: SkillFinding[];
  dropped_fields: string[];
  replaces: { name: string; version: string | null } | null;
}

/** Choose, read what the check found, publish. The archive stays in the browser between the two requests. */
export function UploadSkillForm({ spaceKey, slug }: { spaceKey: string; slug?: string }) {
  const t = useTranslations('skills');
  const format = useFormatter();
  const router = useRouter();
  const [archive, setArchive] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const send = async (file: File, query: Record<string, string>): Promise<Record<string, unknown> | null> => {
    setBusy(true);
    setError(null);
    try {
      const search = new URLSearchParams(slug ? { ...query, slug } : query);
      const response = await fetch(`/api/v1/spaces/${encodeURIComponent(spaceKey)}/skill-packages?${search}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: file,
      });
      const body = (await response.json()) as Record<string, unknown> & {
        error?: { message?: string; details?: { file?: string; reason?: string } };
      };
      if (response.ok) return body;
      const { file: name, reason } = body.error?.details ?? {};
      const key = response.status === 413 ? 'refused_too_large' : `refused_${reason}`;
      const message = t.has(key) ? t(key) : (body.error?.message ?? t('errorGeneric'));
      setError(name ? `${name}: ${message}` : message);
      return null;
    } catch {
      setError(t('uploadFailed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const choose = async (file: File | undefined): Promise<void> => {
    setReport(null);
    setAccepted(false);
    setArchive(file ?? null);
    if (file) setReport((await send(file, { check: 'true' })) as Report | null);
  };

  const publish = async (): Promise<void> => {
    if (!archive || !report) return;
    const saved = await send(archive, { accept: report.sha256 });
    if (saved) router.push(spaceSkillHref(spaceKey, report.slug));
  };

  return (
    <div className="grid gap-6">
      <Card>
        <CardBody className="grid gap-4">
          <Field label={report ? t('otherArchive') : t('archive')} htmlFor="skill-archive">
            <Input
              id="skill-archive"
              type="file"
              accept=".zip,.skill,application/zip"
              disabled={busy}
              onChange={(event) => void choose(event.target.files?.[0])}
            />
          </Field>
          {busy && !report ? <p className="text-sm text-muted-foreground">{t('checking')}</p> : null}
          {error ? <Alert tone="error">{error}</Alert> : null}
        </CardBody>
      </Card>

      {report ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                {report.name}
                {report.version ? ` ${report.version}` : ''}
              </CardTitle>
              <CardDescription>{report.description}</CardDescription>
            </CardHeader>
            <CardBody className="grid gap-3 text-sm">
              <p>
                {t('uploadSlug', { slug: report.slug })}
                {' · '}
                {report.replaces
                  ? t('uploadReplaces', { name: report.replaces.name, version: report.replaces.version ?? 'none' })
                  : t('uploadNew')}
              </p>
              {report.dropped_fields.length > 0 ? (
                <p className="text-muted-foreground">{t('dropped', { fields: report.dropped_fields.join(', ') })}</p>
              ) : null}
              {report.files.length === 0 ? (
                <p className="text-muted-foreground">{t('noFiles')}</p>
              ) : (
                <details>
                  <summary className="cursor-pointer">{t('filesCount', { count: report.files.length })}</summary>
                  <ul className="mt-2 grid gap-1 font-mono text-xs">
                    {report.files.map((file) => (
                      <li key={file.path} className="flex justify-between gap-4">
                        <span className="break-all">{file.path}</span>
                        <span className="shrink-0 text-muted-foreground">
                          {format.number(file.size / 1024, { maximumFractionDigits: 1, style: 'unit', unit: 'kilobyte' })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t(report.findings.length > 0 ? 'findingsHeading' : 'filesHeading')}</CardTitle>
              <CardDescription>{t(report.findings.length > 0 ? 'findingsIntro' : 'findingsNone')}</CardDescription>
            </CardHeader>
            <CardBody className="grid gap-5">
              {report.findings.length > 0 ? (
                <>
                  <SkillFindings findings={report.findings} />
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4"
                      checked={accepted}
                      onChange={(event) => setAccepted(event.target.checked)}
                    />
                    <span>{t('accept')}</span>
                  </label>
                </>
              ) : null}
              <div>
                <Button
                  type="button"
                  disabled={busy || (report.findings.length > 0 && !accepted)}
                  onClick={() => void publish()}
                >
                  {t('publish')}
                </Button>
              </div>
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
