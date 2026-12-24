/** Why something about the people of an organization was refused. The interface has a sentence for each. */
export type MemberErrorCode =
  | 'forbidden'
  | 'email'
  | 'alreadyMember'
  | 'tooMany'
  | 'notFound'
  | 'lastAdmin'
  | 'self'
  | 'invalidInvitation'
  | 'emailTaken'
  | 'password'
  | 'name'
  | 'currentPassword'
  | 'rateLimited'
  | 'code'
  | 'ownTwoStep'
  | 'invalidReset'
  | 'sharedAccount'
  | 'runsServer'
  | 'roleGone'
  | 'roleName'
  | 'roleTaken'
  | 'roleLimit'
  | 'roleReplacement'
  | 'generic';

export class MemberError extends Error {
  constructor(readonly code: MemberErrorCode) {
    super(code);
    this.name = 'MemberError';
  }
}
