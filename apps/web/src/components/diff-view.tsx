import type { DiffHunk, DiffLine, TextDiff } from '@clewwiki/content/diff';

export interface DiffViewLabels {
  /** Read out for the table as a whole. */
  caption: string;
  oldLine: string;
  newLine: string;
  /** Heads of the two columns. */
  before: string;
  after: string;
  added: string;
  removed: string;
  /** Between hunks: "N unchanged lines". */
  skipped: (count: number) => string;
  identical: string;
  onlyLineEndings: string;
  coarse: string;
}

const MARKER: Record<DiffLine['kind'], string> = { context: ' ', added: '+', removed: '−' };

function lineClass(kind: DiffLine['kind']): string {
  if (kind === 'added') return 'bg-success/10';
  if (kind === 'removed') return 'bg-destructive/10';
  return '';
}

/**
 * The text of one line. React escapes it: a line is page content and is shown
 * as the characters it is made of, never parsed as markup or Markdown — a diff
 * that rendered what it compares could not show what changed in the source.
 */
function LineText({ line }: { line: DiffLine }) {
  if (!line.segments) return <>{line.text === '' ? ' ' : line.text}</>;
  return (
    <>
      {line.segments.map((segment, index) =>
        segment.changed ? (
          line.kind === 'added' ? (
            <ins key={index} className="diff-ins">
              {segment.text}
            </ins>
          ) : (
            <del key={index} className="diff-del">
              {segment.text}
            </del>
          )
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

/** True on the first changed row after unchanged ones: where one change starts. */
const startsChange = (lines: readonly DiffLine[], index: number): boolean =>
  lines[index]!.kind !== 'context' && (index === 0 || lines[index - 1]!.kind === 'context');

export function countChanges(diff: TextDiff): number {
  return diff.hunks.reduce(
    (sum, hunk) => sum + hunk.lines.filter((_, index) => startsChange(hunk.lines, index)).length,
    0,
  );
}

function skippedBefore(hunk: DiffHunk, previous: DiffHunk | undefined): number {
  const start = hunk.newLines > 0 ? hunk.newStart : hunk.newStart + 1;
  if (!previous) return Math.max(0, start - 1);
  const previousEnd =
    previous.newLines > 0 ? previous.newStart + previous.newLines - 1 : previous.newStart;
  return Math.max(0, start - previousEnd - 1);
}

/**
 * A unified diff as a table: old line number, new line number, marker, text.
 *
 * Colour is never the only signal — every changed row carries a `+` or `−` and
 * a label for screen readers — and the table scrolls sideways on its own, so a
 * long line does not widen the page.
 */
export function DiffView({
  diff,
  labels,
  newLineCount,
  columns = false,
}: {
  diff: TextDiff;
  labels: DiffViewLabels;
  /** How many lines the newer text has, to say how many are left after the last change. */
  newLineCount: number;
  /** Old on the left, new on the right. */
  columns?: boolean;
}) {
  if (diff.identical) return <p className="text-sm text-muted-foreground">{labels.identical}</p>;
  if (diff.onlyLineEndings) {
    return <p className="text-sm text-muted-foreground">{labels.onlyLineEndings}</p>;
  }

  const last = diff.hunks.at(-1);
  const after = last
    ? Math.max(0, newLineCount - (last.newLines > 0 ? last.newStart + last.newLines - 1 : last.newStart))
    : 0;
  if (columns) return <ColumnsView diff={diff} labels={labels} after={after} />;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {diff.coarse ? <p className="text-xs text-muted-foreground">{labels.coarse}</p> : null}
      <div className="overflow-x-auto rounded-(--radius-base) border border-border">
        <table className="w-full border-collapse font-mono text-xs leading-5">
          <caption className="sr-only">{labels.caption}</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">{labels.oldLine}</th>
              <th scope="col">{labels.newLine}</th>
              <th scope="col" />
              <th scope="col" />
            </tr>
          </thead>
          {diff.hunks.map((hunk, hunkIndex) => {
            const skipped = skippedBefore(hunk, diff.hunks[hunkIndex - 1]);
            return (
              <tbody key={`${hunk.oldStart}-${hunk.newStart}`}>
                {skipped > 0 ? <SkippedRow span={4} text={labels.skipped(skipped)} /> : null}
                {hunk.lines.map((line, index) => (
                  <tr
                    key={index}
                    data-change={startsChange(hunk.lines, index) ? '' : undefined}
                    className={lineClass(line.kind)}
                  >
                    <td className="w-10 select-none px-2 text-right tabular-nums text-muted-foreground">
                      {line.oldNumber ?? ''}
                    </td>
                    <td className="w-10 select-none px-2 text-right tabular-nums text-muted-foreground">
                      {line.newNumber ?? ''}
                    </td>
                    <td className="w-4 select-none text-center" aria-hidden>
                      {MARKER[line.kind]}
                    </td>
                    <td className="whitespace-pre-wrap break-words pr-3">
                      {line.kind === 'context' ? null : (
                        <span className="sr-only">
                          {line.kind === 'added' ? labels.added : labels.removed}:{' '}
                        </span>
                      )}
                      <LineText line={line} />
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          {after > 0 ? (
            <tbody>
              <SkippedRow span={4} text={labels.skipped(after)} />
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}

function SkippedRow({ span, text }: { span: number; text: string }) {
  return (
    <tr className="border-y border-border bg-muted text-muted-foreground">
      <td colSpan={span} className="px-3 py-0.5 font-sans">
        {text}
      </td>
    </tr>
  );
}

interface Row {
  before: DiffLine | null;
  after: DiffLine | null;
  starts: boolean;
}

/** Puts removed and added lines of one change next to each other, in order. */
function rowsOf(lines: readonly DiffLine[]): Row[] {
  const rows: Row[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.kind === 'context') {
      rows.push({ before: line, after: line, starts: false });
      index += 1;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (index < lines.length && lines[index]!.kind !== 'context') {
      (lines[index]!.kind === 'removed' ? removed : added).push(lines[index]!);
      index += 1;
    }
    for (let at = 0; at < Math.max(removed.length, added.length); at += 1) {
      rows.push({ before: removed[at] ?? null, after: added[at] ?? null, starts: at === 0 });
    }
  }
  return rows;
}

function ColumnsView({ diff, labels, after }: { diff: TextDiff; labels: DiffViewLabels; after: number }) {
  const cells = (line: DiffLine | null, side: 'old' | 'new') => (
    <>
      <td
        className={`w-10 select-none px-2 text-right align-top tabular-nums text-muted-foreground ${side === 'new' ? 'border-l border-border' : ''} ${line ? lineClass(line.kind) : 'bg-muted/50'}`}
      >
        {line ? (side === 'old' ? line.oldNumber : line.newNumber) : ''}
      </td>
      <td
        className={`whitespace-pre-wrap pr-3 align-top [overflow-wrap:anywhere] ${line ? lineClass(line.kind) : 'bg-muted/50'}`}
      >
        {line ? (
          <>
            {line.kind === 'context' ? null : (
              <span className="sr-only">{line.kind === 'added' ? labels.added : labels.removed}: </span>
            )}
            <LineText line={line} />
          </>
        ) : null}
      </td>
    </>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {diff.coarse ? <p className="text-xs text-muted-foreground">{labels.coarse}</p> : null}
      <div className="overflow-hidden rounded-(--radius-base) border border-border">
        <table className="w-full table-fixed border-collapse font-mono text-xs leading-5">
          <caption className="sr-only">{labels.caption}</caption>
          <colgroup>
            <col className="w-12" />
            <col />
            <col className="w-12" />
            <col />
          </colgroup>
          <thead>
            <tr className="border-b border-border text-left font-sans text-muted-foreground">
              <th scope="col" colSpan={2} className="px-3 py-1.5 font-medium">
                {labels.before}
              </th>
              <th scope="col" colSpan={2} className="border-l border-border px-3 py-1.5 font-medium">
                {labels.after}
              </th>
            </tr>
          </thead>
          {diff.hunks.map((hunk, hunkIndex) => {
            const skipped = skippedBefore(hunk, diff.hunks[hunkIndex - 1]);
            return (
              <tbody key={`${hunk.oldStart}-${hunk.newStart}`}>
                {skipped > 0 ? <SkippedRow span={4} text={labels.skipped(skipped)} /> : null}
                {rowsOf(hunk.lines).map((row, index) => (
                  <tr key={index} data-change={row.starts ? '' : undefined}>
                    {cells(row.before, 'old')}
                    {cells(row.after, 'new')}
                  </tr>
                ))}
              </tbody>
            );
          })}
          {after > 0 ? (
            <tbody>
              <SkippedRow span={4} text={labels.skipped(after)} />
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}
