import 'server-only';

import { splitParagraphs } from '@clewwiki/content/paragraphs';
import type { ParagraphBlock } from '@clewwiki/content/paragraphs';

import { boundedText } from '../bounded';

/** The blocks of a page that can be commented on; none when it takes too long to find them. */
export const paragraphsOf = (body: string): ParagraphBlock[] =>
  boundedText('markdown', body, () => splitParagraphs(body)) ?? [];
