/** The page about a person or an agent: who they are and what they have been doing. */
export function personHref(actor: { type: 'user' | 'agent'; id: string }): string {
  return `/people/${actor.type}/${encodeURIComponent(actor.id)}`;
}
