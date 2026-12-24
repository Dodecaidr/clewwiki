/**
 * Whether a decision was to remove a page an agent had made. It is stored as a
 * revert to nothing: from version 0, with no version written.
 */
export function isDeclined(review: { decision: string; fromVersion: number; resultVersion: number | null }): boolean {
  return review.decision === 'reverted' && review.fromVersion === 0 && review.resultVersion === null;
}
