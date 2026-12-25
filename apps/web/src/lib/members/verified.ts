import 'server-only';

import { eq } from 'drizzle-orm';
import { users } from '@clewwiki/db';

import { getDatabase } from '../db';

/**
 * Marking an account's address as verified, and what that means here.
 *
 * It means one of two things. **An administrator said this address is this
 * person**: `/setup` for the first account, an invitation for most others. Or
 * the person showed it, by opening a link sent to the address while signed in
 * to the account (`confirm-address.ts`); that is how an account made by asking
 * to join comes to it, when the instance sends mail.
 *
 * It matters because the authentication library will not link an identity from
 * an OpenID Connect provider into a local row whose address is unverified. That
 * rule exists to stop somebody registering an account at a victim's address and
 * waiting for the victim's first sign-on to land in it. An account made by
 * asking to join is exactly such an account until its address is confirmed, and
 * the rule holds for it. For one an administrator invited it does not: without
 * this, single sign-on would refuse everybody who was invited.
 *
 * Besides that, the daily message goes to verified addresses only: somebody who
 * asked to join typed an address nobody has vouched for.
 */
export async function markEmailVerified(userId: string): Promise<void> {
  await getDatabase().update(users).set({ emailVerified: true }).where(eq(users.id, userId));
}

export async function isEmailVerified(userId: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ verified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.verified ?? false;
}
