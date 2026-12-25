import { describeBlockIssue, validateContentBlocks } from '@clewwiki/content/blocks';
import type { BlockIssue } from '@clewwiki/content/blocks';

import { boundedSave } from '../bounded';
import { PageServiceError } from './errors';
import { drawUnbounded } from './markdown';
import { chargeSave, saveWait } from './save-allowance';

/**
 * Structured blocks on write.
 *
 * Every chart block is validated against the chart schema and every Mermaid
 * block gets its structural check before a body is stored — for a browser
 * save and an agent write alike, because both reach the page service. The
 * refusal is a `validation` error whose details point at the block, so the
 * writer can fix exactly that block and try again.
 */

/** Blocks and errors per block carried in one refusal; the message names the first. */
const MAX_REPORTED_BLOCKS = 20;
const MAX_REPORTED_ERRORS = 20;

function capped(issue: BlockIssue): BlockIssue {
  return { ...issue, errors: issue.errors.slice(0, MAX_REPORTED_ERRORS) };
}

export function contentBlockErrorDetails(issues: BlockIssue[]): Record<string, unknown> | null {
  const [first] = issues;
  if (!first) return null;
  const head = capped(first);
  return {
    block_index: head.block_index,
    line: head.line,
    language: head.language,
    errors: head.errors,
    blocks: issues.slice(0, MAX_REPORTED_BLOCKS).map(capped),
  };
}

/** `writer` is whoever pays for the time the check takes; left out for an import, which has limits of its own. */
export function assertValidContentBlocks(body: string, writer?: string): void {
  const wait = writer === undefined ? 0 : saveWait(writer);
  if (wait > 0) {
    throw new PageServiceError('rate_limited', `Your last pages took the server long to check. Save again in ${wait} s`, {
      reason: 'save_time',
      retry_after_seconds: wait,
    });
  }
  const started = performance.now();
  const issues = boundedSave(body, () => {
    const found = validateContentBlocks(body);
    if (found.length === 0) drawUnbounded(body);
    return found;
  });
  if (writer !== undefined) chargeSave(writer, performance.now() - started);
  if (issues === null) {
    throw new PageServiceError(
      'validation',
      'The page takes the server too long to draw. Put pasted data in a code block, break up very long paragraphs, lists and tables, or split the page',
      { reason: 'too_slow_to_draw' },
    );
  }
  const details = contentBlockErrorDetails(issues);
  if (!details || !issues[0]) return;
  throw new PageServiceError('validation', describeBlockIssue(issues[0]), details);
}

/** Reads block issues back out of error details, for the editor to show them. */
export function blockIssuesFromDetails(details: Record<string, unknown> | undefined): BlockIssue[] {
  const blocks = details?.blocks;
  if (!Array.isArray(blocks)) return [];
  return blocks.filter(
    (block): block is BlockIssue =>
      typeof block === 'object' &&
      block !== null &&
      typeof (block as BlockIssue).block_index === 'number' &&
      typeof (block as BlockIssue).line === 'number' &&
      Array.isArray((block as BlockIssue).errors),
  );
}
