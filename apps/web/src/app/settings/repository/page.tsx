import { redirect } from 'next/navigation';

import { loginHref } from '@/lib/login-href';
import { getSessionContext } from '@/lib/session';
import { spaceSettingsHref } from '@/lib/spaces/urls';
import { findSpaces } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

/**
 * The repository used to be one setting for the whole workspace. It is now
 * part of each space's settings; with exactly one space there is no question
 * which one was meant, otherwise the space list is where to pick.
 */
export default async function LegacyRepositorySettings(): Promise<never> {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const spaces = await findSpaces(session);
  const [only] = spaces;
  redirect(spaces.length === 1 && only ? spaceSettingsHref(only.key) : '/');
}
