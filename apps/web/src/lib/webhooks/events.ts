/** What a space can report, and which audit rows make it up. */
export const WEBHOOK_TOPICS = {
  pages: [
    'page.created',
    'page.updated',
    'page.archived',
    'page.unarchived',
    'page.deleted',
    'page.restored',
    'page.moved_to_space',
  ],
  reviews: ['page.review_accepted', 'page.review_reverted', 'page.review_declined'],
  comments: ['comment.opened', 'comment.replied'],
  discussions: ['discussion.opened', 'discussion.resolved'],
  releases: ['release.shipped'],
} as const;

export type WebhookTopic = keyof typeof WEBHOOK_TOPICS;
export const webhookTopics = Object.keys(WEBHOOK_TOPICS) as WebhookTopic[];

export function isWebhookTopic(value: unknown): value is WebhookTopic {
  return typeof value === 'string' && value in WEBHOOK_TOPICS;
}

export function actionsOf(topics: readonly string[]): string[] {
  return topics.filter(isWebhookTopic).flatMap((topic) => [...WEBHOOK_TOPICS[topic]]);
}

/**
 * Titles and names are people's own words. In a chat `<!channel>` and `@here`
 * would call everybody, and a link in angle brackets could hide its address.
 */
export function chatSafe(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replaceAll('<', '‹').replaceAll('>', '›').replaceAll('@', '@\u200b');
}
