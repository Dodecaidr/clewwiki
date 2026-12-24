import type { RevisionReviewStatus } from '@/lib/reviews/service';

const CLASSES: Record<RevisionReviewStatus, string> = {
  pending: 'font-semibold text-destructive',
  accepted: 'text-muted-foreground',
  reverted: 'text-muted-foreground',
  edited: 'text-muted-foreground',
  none: '',
};

/** What became of a revision, in a word. A person's own revision has nothing to say. */
export function ReviewStatusBadge({
  status,
  label,
}: {
  status: RevisionReviewStatus;
  label: string;
}) {
  if (status === 'none') return null;
  return (
    <span className={`text-sm ${CLASSES[status]}`}>
      {label}
    </span>
  );
}
