'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Select } from '@/components/ui/field';
import type { FlatTreeEntry } from '@/lib/spaces/tree';

type Node = FlatTreeEntry & { parentId: string | null };
type Problem = 'placeTaken' | 'placeHeld' | 'refusedTooDeep' | 'refusedNotFound' | 'refusedGeneric';

const FIRST = 'first';

/** Another place in the same space: the page above, and the one it comes after. */
export function PlacePageForm({
  pageId,
  segment,
  parentId,
  nodes,
  cancelHref,
}: {
  pageId: string;
  segment: string;
  parentId: string | null;
  /** The space's pages in order, without those below this one. */
  nodes: Node[];
  cancelHref: string;
}) {
  const t = useTranslations('movePage');
  const router = useRouter();
  const siblingsOf = (parent: string) => nodes.filter((node) => (node.parentId ?? '') === parent);
  const lastOf = (parent: string) => siblingsOf(parent).filter((node) => node.id !== pageId).at(-1)?.id ?? FIRST;
  const start = parentId ?? '';
  const own = siblingsOf(start);
  const [parent, setParent] = useState(start);
  const [after, setAfter] = useState(own[own.findIndex((node) => node.id === pageId) - 1]?.id ?? FIRST);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const above = nodes.find((node) => node.id === parent);
  const neighbours = siblingsOf(parent).filter((node) => node.id !== pageId);

  async function submit() {
    setPending(true);
    setProblem(null);
    let status = 0;
    let reason: string | undefined;
    try {
      const response = await fetch(`/api/v1/pages/${pageId}/place`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(parent === start ? {} : { parent_id: parent === '' ? null : parent }),
          after: after === FIRST ? null : after,
        }),
      });
      if (response.ok) {
        router.push(cancelHref);
        router.refresh();
        return;
      }
      status = response.status;
      const answer = (await response.json().catch(() => null)) as { error?: { details?: { reason?: string } } } | null;
      reason = answer?.error?.details?.reason;
    } catch {
      // Answered below as the general failure.
    }
    setPending(false);
    setProblem(
      status === 409
        ? reason === 'path_taken'
          ? 'placeTaken'
          : 'placeHeld'
        : status === 400
          ? 'refusedTooDeep'
          : status === 404
            ? 'refusedNotFound'
            : 'refusedGeneric',
    );
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {problem ? <Alert tone="error">{t(problem)}</Alert> : null}
      <Field
        label={t('parent')}
        htmlFor="place-parent"
        hint={parent === start ? undefined : t('placePath', { path: `${above?.path ?? ''}/${segment}` })}
      >
        <Select
          id="place-parent"
          value={parent}
          onChange={(event) => {
            setParent(event.target.value);
            setAfter(lastOf(event.target.value));
          }}
        >
          <option value="">{t('parentNone')}</option>
          {nodes
            .filter((node) => node.id !== pageId)
            .map((node) => (
              <option key={node.id} value={node.id}>
                {`${'\u00a0\u00a0'.repeat(node.depth)}${node.title}`}
              </option>
            ))}
        </Select>
      </Field>
      <Field label={t('after')} htmlFor="place-after">
        <Select id="place-after" value={after} onChange={(event) => setAfter(event.target.value)}>
          <option value={FIRST}>{t('afterNone')}</option>
          {neighbours.map((node) => (
            <option key={node.id} value={node.id}>
              {node.title}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {t('submitHere')}
        </Button>
        <Link href={cancelHref} className={buttonVariants({ variant: 'outline' })}>
          {t('cancel')}
        </Link>
      </div>
    </form>
  );
}
