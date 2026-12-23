import Link from 'next/link';
import { cache, Fragment } from 'react';

import { splitMentions } from '@/lib/mentions/parse';
import { mentionLinker } from '@/lib/mentions/service';
import { getSessionContext } from '@/lib/session';

/** One lookup for all the messages of a page. */
const linkerFor = cache(mentionLinker);

/** Somebody's words as they typed them, with the people and agents they name as links. */
export async function MentionText({ text }: { text: string }) {
  const parts = splitMentions(text);
  const session = parts.some((part) => part.name !== null) ? await getSessionContext() : null;
  if (!session) return text;
  const linker = await linkerFor(session.workspace.id);
  return parts.map((part, index) => {
    const href = part.name === null ? null : linker(part.name);
    return href === null ? (
      <Fragment key={index}>{part.text}</Fragment>
    ) : (
      <Link key={index} href={href} className="font-medium underline underline-offset-2">
        @{part.name}
      </Link>
    );
  });
}
