'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { deleteUnsavedText } from '@/lib/collab/unsaved';
import { canWriteSpace } from '@/lib/roles';
import { getWriterSession } from '@/lib/session';
import { findPage } from '@/lib/spaces/visibility';

export interface UnsavedTextState {
  error?: string;
}

/** Throws away one text that was set aside. Whoever may edit the page may do it. */
export async function deleteUnsavedTextAction(_previous: UnsavedTextState, formData: FormData): Promise<UnsavedTextState> {
  const session = await getWriterSession();
  if (!session) return { error: 'forbidden' };
  const parsed = z
    .object({ pageId: z.uuid(), textId: z.uuid() })
    .safeParse({ pageId: formData.get('pageId'), textId: formData.get('textId') });
  if (!parsed.success) return { error: 'validation' };
  const page = await findPage(session, parsed.data.pageId);
  if (!page) return { error: 'not_found' };
  if (!canWriteSpace(session, page.spaceId)) return { error: 'forbidden' };
  await deleteUnsavedText(page, parsed.data.textId);
  revalidatePath('/', 'layout');
  return {};
}
