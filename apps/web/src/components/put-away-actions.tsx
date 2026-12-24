'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Ask } from '@/components/ask';
import { tellPutAway } from '@/components/put-away-notice';
import { Button } from '@/components/ui/button';

type Problem = 'taken' | 'parentGone' | 'parentArchived' | 'claimed' | 'forbidden' | 'generic';

async function call(path: string, method: string, body?: unknown): Promise<{ ok: boolean; problem: Problem }> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.ok) return { ok: true, problem: 'generic' };
    if (response.status === 403) return { ok: false, problem: 'forbidden' };
    const answer = (await response.json().catch(() => null)) as { error?: { details?: { reason?: string } } } | null;
    const reason = answer?.error?.details?.reason;
    return {
      ok: false,
      problem:
        reason === 'path_taken' || reason === 'name_taken'
          ? 'taken'
          : reason === 'parent_deleted' || reason === 'parent_moved'
            ? 'parentGone'
            : reason === 'parent_archived'
              ? 'parentArchived'
              : reason === 'claimed'
                ? 'claimed'
                : 'generic',
    };
  } catch {
    return { ok: false, problem: 'generic' };
  }
}

/**
 * What can be done with one entry of the trash or the archive. A page whose old
 * place is gone is offered the top of the space rather than a dead end.
 */
export function PutAwayActions({
  kind,
  id,
  title,
  from,
  canRestore,
  canPurge = false,
}: {
  kind: 'page' | 'file';
  id: string;
  title: string;
  from: 'trash' | 'archive';
  canRestore: boolean;
  canPurge?: boolean;
}) {
  const t = useTranslations('putAway');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const wording = (what: Problem) => t(what === 'taken' ? (kind === 'page' ? 'takenPage' : 'takenFile') : what);

  async function run(path: string, method: string, body?: unknown) {
    setPending(true);
    const result = await call(path, method, body);
    setPending(false);
    setProblem(result.ok ? null : result.problem);
    if (!result.ok) return;
    tellPutAway({ what: 'restoredDone', title });
    router.refresh();
  }

  const base = kind === 'page' ? `/api/v1/pages/${id}` : `/api/v1/files/${id}`;
  const restorePath = from === 'archive' ? `${base}/unarchive` : kind === 'page' ? `${base}/restore` : `${base}/undelete`;
  const relocatable = kind === 'page' && from === 'trash' && (problem === 'taken' || problem === 'parentGone' || problem === 'parentArchived');

  return (
    <div className="grid gap-2 sm:justify-items-end">
      <div className="flex flex-wrap gap-2">
        {canRestore ? (
          <Button
            variant="outline"
            size="sm"
            aria-disabled={pending}
            aria-label={t('restoreLabel', { title })}
            onClick={() => pending || void run(restorePath, 'POST', from === 'trash' && kind === 'page' ? {} : undefined)}
          >
            {t('restore')}
          </Button>
        ) : null}
        {canPurge ? (
          <Ask
            destructive
            label={t('purge')}
            accessibleLabel={t('purgeLabel', { title })}
            title={t('purgeAsk', { title })}
            description={t(kind === 'page' ? 'purgePageWhat' : 'purgeFileWhat')}
            confirm={t('purge')}
            onConfirm={async () => {
              const result = await call(`/api/v1/trash/${kind}s/${id}`, 'DELETE');
              if (result.ok) {
                tellPutAway({ what: 'purgedDone', title });
                router.refresh();
              }
              return result.ok ? null : wording(result.problem);
            }}
          />
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="max-w-sm text-sm text-destructive">
          {wording(problem)}
        </p>
      ) : null}
      {relocatable ? (
        <Button size="sm" disabled={pending} onClick={() => void run(restorePath, 'POST', { relocate: true })}>
          {t('restoreTop')}
        </Button>
      ) : null}
    </div>
  );
}
