import 'server-only';

import { cookies, headers } from 'next/headers';
import type { MembershipRole, Workspace } from '@clewwiki/db';

import { auth } from './auth';
import { lacksTwoStep } from './members/two-step-rule';
import { canWrite, mayComment } from './roles';
import type { SpaceRights } from './roles';
import { ORG_COOKIE, getActiveMembership, getWorkspaceById } from './workspace';
import { spaceRightsForUser } from './spaces/visibility';

export interface SessionContext extends SpaceRights {
  userId: string;
  name: string;
  email: string;
  role: MembershipRole;
  workspace: Workspace;
  /** The workspace's id again, so that a session is a `Viewer` as it stands. */
  workspaceId: string;
  /**
   * The spaces this person can see, or `null` for all of them. Pages and server
   * actions look spaces and pages up through `lib/spaces/visibility` with the
   * session as the viewer, which is what makes a restricted space not exist for
   * somebody who is not in it.
   */
  spaceIds: string[] | null;
  /** What an administrator let this person do besides their role; see `lib/roles`. */
  canCreateSpaces: boolean;
  canConnectAgents: boolean;
  canComment: boolean;
  canDelete: boolean;
}

/**
 * Session plus workspace membership, resolved from the request cookies.
 *
 * Every page that renders workspace data calls this rather than reading the
 * session alone: a signed-in account with no membership has no workspace to
 * show, and that distinction has to be visible to the caller. Neither does a
 * member whose organization asks for a second step they have not set up.
 */
export async function getSessionContext(): Promise<SessionContext | null> {
  const session = await getAccountSession();
  if (!session || (await lacksTwoStep(session.workspace, session.userId))) return null;
  return session;
}

/**
 * The same without the organization's rule about the second step. For the
 * actions on one's own account and the screen where the second step is set up,
 * which somebody the rule shuts out has to reach; nothing of the organization
 * may be read or changed with it.
 */
export async function getAccountSession(): Promise<SessionContext | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  // The organization the reader switched to, if they are still in it.
  const chosen = (await cookies()).get(ORG_COOKIE)?.value;
  const membership = await getActiveMembership(session.user.id, chosen);
  if (!membership) return null;

  const workspace = await getWorkspaceById(membership.workspaceId);
  if (!workspace) return null;

  return {
    userId: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role: membership.role,
    workspace,
    workspaceId: workspace.id,
    canCreateSpaces: membership.canCreateSpaces,
    canConnectAgents: membership.canConnectAgents,
    canComment: membership.canComment,
    canDelete: membership.canDelete,
    ...(await spaceRightsForUser(workspace.id, session.user.id, membership.role)),
  };
}

/**
 * True for a member the rule about the second step shuts out. What is shown or
 * done by account rather than by organization — running the instance — asks this.
 */
export async function awaitsTwoStep(): Promise<boolean> {
  const session = await getAccountSession();
  return session !== null && (await lacksTwoStep(session.workspace, session.userId));
}

/**
 * The session, when it belongs to somebody who may write: `null` for a viewer
 * as for nobody. Server actions that change content ask for this instead of
 * `getSessionContext`, so a viewer's request fails exactly the way an
 * unauthenticated one does — there is no third branch to forget.
 *
 * The session it returns sees only the spaces its owner may *change*. An action
 * looks its space or page up before touching it, so somebody who only reads a
 * space cannot name anything in it to an action, and no action has to remember
 * to check.
 */
export async function getWriterSession(): Promise<SessionContext | null> {
  const session = await getSessionContext();
  return session && canWrite(session.role) ? { ...session, spaceIds: session.writableSpaceIds } : null;
}

/**
 * The session, when it belongs to somebody who takes part in comments and
 * discussions: every writer, and a viewer whose role allows it. It sees the
 * spaces they may comment in. For the actions that write a comment, a thread or
 * a message and nothing else; `tests/viewer-role-guard.test.ts` lists them.
 */
export async function getCommenterSession(): Promise<SessionContext | null> {
  const session = await getSessionContext();
  return session && mayComment(session) ? { ...session, spaceIds: session.commentableSpaceIds } : null;
}

/**
 * The signed-in account whether or not it belongs to any organization — for
 * the few screens that serve exactly that case: waiting for approval, asking
 * to join one more organization, accepting an invitation with an account that
 * already exists.
 */
export async function getSignedInUser(): Promise<{ id: string; name: string; email: string } | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  return { id: session.user.id, name: session.user.name, email: session.user.email };
}
