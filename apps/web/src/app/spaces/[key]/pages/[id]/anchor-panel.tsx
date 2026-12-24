'use client';

import { useActionState } from 'react';

import {
  checkAnchorsAction,
  confirmAnchorAction,
  createAnchorAction,
  deleteAnchorAction,
} from '@/app/pages/anchor-actions';
import type { AnchorActionState } from '@/app/pages/anchor-actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Section } from '@/components/ui/section';
import { cn } from '@/lib/utils';

/**
 * The anchors panel.
 *
 * Three states are shown three ways rather than as one badge: `stale` is a
 * diff to read, `moved-renamed` says where the declaration went, and `lost`
 * says a decision is needed. Collapsing them would be the quickest way to make
 * the whole mechanism ignorable.
 *
 * Everything the panel shows about the repository — a path, a symbol, a line
 * number — is displayed as text. Nothing here is a link that would fetch it,
 * and nothing is rendered as markup.
 */

const initialState: AnchorActionState = {};

export interface AnchorPanelItem {
  anchorId: string;
  state: 'fresh' | 'stale' | 'moved-renamed' | 'lost';
  kind: string;
  qualifiedName: string;
  fileHint: string;
  sectionId: string | null;
  fallback: boolean;
  lineStart: number | null;
  lineEnd: number | null;
  /** One ready-made sentence about what the last check found. */
  detailLabel: string | null;
  lastCheckedLabel: string | null;
}

export interface AnchorPanelLabels {
  heading: string;
  empty: string;
  noRepository: string;
  checkNow: string;
  confirm: string;
  remove: string;
  addHeading: string;
  fileLabel: string;
  fileHint: string;
  targetLabel: string;
  targetHint: string;
  sectionLabel: string;
  sectionHint: string;
  add: string;
  wholePage: string;
  sectionPrefix: string;
  fallbackLabel: string;
  fallbackShare: string;
  lastChecked: string;
  errorGeneric: string;
  states: Record<AnchorPanelItem['state'], string>;
}

function AnchorRow({
  anchor,
  labels,
  canConfirm,
  readOnly,
}: {
  anchor: AnchorPanelItem;
  labels: AnchorPanelLabels;
  canConfirm: boolean;
  readOnly: boolean;
}) {
  const [confirmState, confirmAction, confirming] = useActionState(
    confirmAnchorAction,
    initialState,
  );
  const [removeState, removeAction, removing] = useActionState(deleteAnchorAction, initialState);
  const failure = confirmState.error ?? removeState.error;

  return (
    <li className="row">
      <div className="grid min-w-0 gap-1">
        <p className="font-mono [overflow-wrap:anywhere]">
          {anchor.kind} {anchor.qualifiedName}
        </p>
        <p className="font-mono text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {anchor.fileHint}
          {anchor.lineStart !== null && anchor.lineEnd !== null ? `:${anchor.lineStart}-${anchor.lineEnd}` : ''}
        </p>
        <p className="text-sm text-muted-foreground">
          {[
            anchor.sectionId ? `${labels.sectionPrefix} ${anchor.sectionId}` : labels.wholePage,
            anchor.fallback ? labels.fallbackLabel : null,
            anchor.lastCheckedLabel,
          ]
            .filter(Boolean)
            .join('. ')}
        </p>
        {anchor.detailLabel ? <p>{anchor.detailLabel}</p> : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {labels.errorGeneric}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <span className={cn('mr-2 text-sm', anchor.state === 'fresh' ? 'text-muted-foreground' : 'font-semibold text-destructive')}>
          {labels.states[anchor.state]}
        </span>
        {readOnly ? null : (
          <>
            {canConfirm ? (
              <form action={confirmAction}>
                <input type="hidden" name="anchorId" value={anchor.anchorId} />
                <Button type="submit" variant="outline" size="sm" disabled={confirming}>
                  {labels.confirm}
                </Button>
              </form>
            ) : null}
            <form action={removeAction}>
              <input type="hidden" name="anchorId" value={anchor.anchorId} />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={removing}
                aria-label={`${labels.remove}: ${anchor.qualifiedName}`}
              >
                {labels.remove}
              </Button>
            </form>
          </>
        )}
      </div>
    </li>
  );
}

export function AnchorPanel({
  readOnly = false,
  pageId,
  anchors,
  labels,
  hasRepository,
  fallbackShareLabel,
}: {
  /** True for a viewer: the anchors and their states are shown, and nothing that changes them. */
  readOnly?: boolean;
  pageId: string;
  anchors: AnchorPanelItem[];
  labels: AnchorPanelLabels;
  hasRepository: boolean;
  fallbackShareLabel: string | null;
}) {
  const [checkState, checkAction, checking] = useActionState(checkAnchorsAction, initialState);
  const [createState, createAction, creating] = useActionState(createAnchorAction, initialState);

  return (
    <Section
      title={labels.heading}
      note={
        <>
          {fallbackShareLabel ? <p>{fallbackShareLabel}</p> : null}
          {hasRepository && !readOnly && anchors.length > 0 ? (
            <form action={checkAction}>
              <input type="hidden" name="pageId" value={pageId} />
              <Button type="submit" variant="outline" size="sm" disabled={checking}>
                {labels.checkNow}
              </Button>
            </form>
          ) : null}
        </>
      }
    >
      <div className="grid gap-5">
        {checkState.error ? <Alert tone="error">{checkState.message ?? labels.errorGeneric}</Alert> : null}

        {anchors.length === 0 ? (
          <p className="max-w-[44rem] text-muted-foreground">{hasRepository ? labels.empty : labels.noRepository}</p>
        ) : (
          <ul className="rows">
            {anchors.map((anchor) => (
              <AnchorRow
                key={anchor.anchorId}
                anchor={anchor}
                labels={labels}
                canConfirm={anchor.state === 'stale' || anchor.state === 'moved-renamed'}
                readOnly={readOnly}
              />
            ))}
          </ul>
        )}

        {hasRepository && !readOnly ? (
          <details open={createState.error ? true : undefined}>
            <summary className="tlink inline-block cursor-pointer list-none">{labels.addHeading}</summary>
            <form action={createAction} className="mt-5 grid gap-5">
              <input type="hidden" name="pageId" value={pageId} />
              <Field label={labels.fileLabel} htmlFor="anchor-file" hint={labels.fileHint}>
                <Input id="anchor-file" name="file" required maxLength={512} />
              </Field>
              <Field label={labels.targetLabel} htmlFor="anchor-target" hint={labels.targetHint}>
                <Input id="anchor-target" name="target" maxLength={500} />
              </Field>
              <Field label={labels.sectionLabel} htmlFor="anchor-section" hint={labels.sectionHint}>
                <Input id="anchor-section" name="sectionId" maxLength={200} />
              </Field>
              {createState.error ? <Alert tone="error">{createState.message ?? labels.errorGeneric}</Alert> : null}
              <div>
                <Button type="submit" disabled={creating}>
                  {labels.add}
                </Button>
              </div>
            </form>
          </details>
        ) : null}
      </div>
    </Section>
  );
}
