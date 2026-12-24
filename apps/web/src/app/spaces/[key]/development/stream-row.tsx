import Link from 'next/link';
import { Fragment } from 'react';

import type { TrackerIssue } from '@/lib/trackers/client';
import { cn } from '@/lib/utils';

export interface StreamRowData {
  id: string;
  href: string;
  title: string;
  ref: string | null;
  state: string;
  stateLabel: string;
  merged: boolean;
  /** A person says merged, the repository does not. */
  mergedByHand: boolean;
  ahead: number | null;
  behind: number | null;
  branchGone: boolean;
  lastCommitAt: string | null;
  openProblems: number;
  issues: Array<{ key: string; url: string | null; issue: TrackerIssue | null }>;
  releaseName: string | null;
}

export interface StreamRowLabels {
  merged: string;
  notMerged: string;
  mergedByHand: string;
  ahead: (count: number) => string;
  behind: (count: number) => string;
  branchGone: string;
  problems: (count: number) => string;
  noBranch: string;
}

/** Where a line of work stands, in one line of text. */
export function StreamFacts({ row, labels }: { row: StreamRowData; labels: StreamRowLabels }) {
  const merged = row.mergedByHand ? labels.mergedByHand : row.merged ? labels.merged : null;
  const facts = [
    // "Merged" twice in a row says nothing the second time.
    row.state === 'merged' && merged ? null : row.stateLabel,
    merged ?? (row.state === 'merged' ? labels.notMerged : null),
    row.ref === null ? labels.noBranch : null,
    row.branchGone && !row.merged ? <span className="text-destructive">{labels.branchGone}</span> : null,
    row.ahead !== null && !row.merged ? labels.ahead(row.ahead) : null,
    row.behind !== null && row.behind > 0 && !row.merged ? labels.behind(row.behind) : null,
    row.lastCommitAt,
    row.openProblems > 0 ? <strong className="font-semibold text-foreground">{labels.problems(row.openProblems)}</strong> : null,
  ].filter((fact) => fact !== null);
  return (
    <span>
      {facts.map((fact, index) => (
        <Fragment key={index}>
          {index > 0 ? ', ' : null}
          {fact}
        </Fragment>
      ))}
    </span>
  );
}

/** One line of development in a list: where its branch stands, its issues, its open problems. */
export function StreamRow({ row, labels, trailing }: { row: StreamRowData; labels: StreamRowLabels; trailing?: React.ReactNode }) {
  const named = row.ref !== null && row.ref !== row.title;
  return (
    <li className="row">
      <div className="grid min-w-0 gap-1">
        <Link href={row.href} className={cn('row-title justify-self-start hover:underline', row.ref === row.title && 'font-mono text-base font-medium')}>
          {row.title}
        </Link>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {named ? <span className="font-mono [overflow-wrap:anywhere]">{row.ref}</span> : null}
          <StreamFacts row={row} labels={labels} />
          {row.releaseName ? <span>→ {row.releaseName}</span> : null}
          {row.issues.map(({ key, url, issue }) => (
            <a
              key={key}
              href={url ?? undefined}
              rel="noopener noreferrer"
              title={issue ? `${issue.summary}${issue.status ? ` — ${issue.status}` : ''}` : undefined}
              className={cn('font-mono', url && 'tlink hover:text-foreground', issue?.resolved && 'line-through')}
            >
              {key}
              {issue?.status ? ` · ${issue.status}` : ''}
            </a>
          ))}
        </div>
      </div>
      {trailing ? <div className="shrink-0">{trailing}</div> : null}
    </li>
  );
}
