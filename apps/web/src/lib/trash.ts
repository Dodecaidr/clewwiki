import 'server-only';

import { canManageSpace, canWriteSpace, mayDelete } from './roles';
import type { SpaceRights } from './roles';
import type { MembershipRole } from '@clewwiki/db';

/**
 * Who may do what with the trash of a space.
 *
 * Whoever runs the space takes out anything and deletes for good. A writer
 * takes out what they put in themselves, which is the usual case: a mistake
 * noticed a minute later. An agent token does neither, however it is scoped.
 */
export interface TrashHolder extends SpaceRights {
  role: MembershipRole;
  userId: string;
  canDelete: boolean;
}

export function mayRestore(
  person: TrashHolder,
  item: { spaceId: string; deletedByType: string | null; deletedById: string | null },
): boolean {
  if (canManageSpace(person, item.spaceId)) return true;
  return canWriteSpace(person, item.spaceId) && item.deletedByType === 'user' && item.deletedById === person.userId;
}

export function mayPurge(person: TrashHolder, spaceId: string): boolean {
  return canManageSpace(person, spaceId) && mayDelete(person);
}
