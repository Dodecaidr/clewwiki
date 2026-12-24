import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ActorName } from '@/components/actor-name';
import { CopyBlock } from '@/components/copy-block';
import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Select } from '@/components/ui/field';
import { Section } from '@/components/ui/section';
import { Mark } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { getAuthBaseUrl } from '@/lib/env';
import { listCustomRoles } from '@/lib/members/custom-roles';
import { listInvitations, listMembers } from '@/lib/members/service';
import { countWithoutTwoStep, readTwoStepRule } from '@/lib/members/two-step-rule';
import { passwordSignInAllowed } from '@/lib/password-sign-in';
import { listPendingAccessRequests, readRegistrationMode } from '@/lib/orgs/access';
import { getSessionContext } from '@/lib/session';
import { getWhen } from '@/lib/when';

import { decideAccessAction, setRegistrationAction } from './access-actions';
import { InviteForm, MemberMenu, TwoStepRuleForm, RenewInvitationButton, RevokeInvitationButton, RoleForm, RoleOptions } from './member-forms';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('members');
  return { title: t('title') };
}

export default async function MembersPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('members');
  const when = await getWhen();
  const isAdmin = session.role === 'admin';
  const [members, invitations, requests, named] = await Promise.all([
    listMembers(session.workspace.id),
    isAdmin ? listInvitations(session.workspace.id) : Promise.resolve([]),
    isAdmin ? listPendingAccessRequests(session.workspace.id) : Promise.resolve([]),
    isAdmin ? listCustomRoles(session.workspace.id) : Promise.resolve([]),
  ]);
  const passwords = passwordSignInAllowed();
  const withoutTwoStep = isAdmin && passwords ? await countWithoutTwoStep(session.workspace.id) : 0;
  const registration = readRegistrationMode(session.workspace);
  const registerLink = `${getAuthBaseUrl().replace(/\/+$/, '')}/o/${session.workspace.slug}/register`;

  return (
    <div>
      <PageHead title={t('title')} />

      {isAdmin ? (
        <Section title={t('inviteHeading')} note={<p>{t('inviteIntro')}</p>}>
          <InviteForm named={named} />
        </Section>
      ) : null}

      {isAdmin && passwords ? (
        <Section title={t('twoStepRuleHeading')} note={<p>{t('twoStepRuleIntro')}</p>}>
          <TwoStepRuleForm required={readTwoStepRule(session.workspace)} without={withoutTwoStep} />
        </Section>
      ) : null}

      {invitations.length > 0 ? (
        <Section title={t('pendingHeading', { count: invitations.length })}>
          <ul className="rows">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <span className="row-title">{invitation.email}</span>
                  <span className="text-sm text-muted-foreground">
                    {invitation.customRoleName ?? t(`role_${invitation.role}`)},{' '}
                    {invitation.state === 'expired' ? t('expired') : t('expiresAt', { when: when(invitation.expiresAt, { dayOnly: true }) })}
                  </span>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <RenewInvitationButton
                    email={invitation.email}
                    role={named.find((role) => role.name === invitation.customRoleName)?.id ?? invitation.role}
                  />
                  <RevokeInvitationButton invitationId={invitation.id} email={invitation.email} />
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {isAdmin ? (
        <Section title={t('accessHeading')} note={<p>{t('accessIntro')}</p>}>
          <form action={setRegistrationAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>{registration === 'approval' ? t('registrationOn') : t('registrationOff')}</span>
            <input type="hidden" name="mode" value={registration === 'approval' ? 'off' : 'approval'} />
            <Button type="submit" variant="outline" size="sm">
              {registration === 'approval' ? t('registrationTurnOff') : t('registrationTurnOn')}
            </Button>
          </form>
          {registration === 'approval' ? (
            <div className="mt-4">
              <CopyBlock code={registerLink} label={t('registrationLink')} wrap />
            </div>
          ) : null}
          {requests.length > 0 ? (
            <>
              <h3 className="mt-6 font-semibold">{t('requestsHeading', { count: requests.length })}</h3>
              <ul className="rows">
                {requests.map((request) => (
                  <li key={request.id} className="row">
                    <div className="grid min-w-0 gap-1">
                      <span className="row-title">{request.name}</span>
                      <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {request.email}, {when(request.createdAt)}
                      </span>
                      {request.message ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{request.message}</p> : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <form action={decideAccessAction} className="flex items-center gap-2">
                        <input type="hidden" name="requestId" value={request.id} />
                        <input type="hidden" name="decision" value="approve" />
                        <Select name="role" defaultValue="viewer" aria-label={`${t('roleLabel')}: ${request.name}`} className="w-40">
                          <RoleOptions named={named} />
                        </Select>
                        <Button type="submit" aria-label={`${t('approve')}: ${request.name}`}>
                          {t('approve')}
                        </Button>
                      </form>
                      <form action={decideAccessAction}>
                        <input type="hidden" name="requestId" value={request.id} />
                        <input type="hidden" name="decision" value="reject" />
                        <Button type="submit" variant="outline" aria-label={`${t('reject')}: ${request.name}`}>
                          {t('reject')}
                        </Button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : registration === 'approval' ? (
            <p className="mt-4 text-muted-foreground">{t('requestsNone')}</p>
          ) : null}
        </Section>
      ) : null}

      <Section
        title={t('membersHeading', { count: members.length })}
        note={
          <>
            {isAdmin ? (
              <Link href="/settings/members/roles" className="tlink text-foreground">
                {t('rolesTitle')}
              </Link>
            ) : null}
            <p>{t('rolesHint')}</p>
          </>
        }
      >
        <ul className="rows">
          {members.map((member) => {
            const role = member.customRole?.id ?? member.role;
            const held = { userId: member.userId, name: member.name, role, canCreateSpaces: member.canCreateSpaces, canConnectAgents: member.canConnectAgents };
            // Remounted when what is saved changes, so the forms show what is stored.
            const key = `${role}-${member.canCreateSpaces}-${member.canConnectAgents}-${member.twoStep}`;
            return (
              <li key={member.userId} className="row">
                <div className="flex min-w-0 gap-3">
                  <Mark type="user" name={member.name} />
                  <div className="grid min-w-0 gap-1">
                    <span className="row-title">
                      <ActorName type="user" id={member.userId}>
                        {member.name}
                      </ActorName>
                      {member.userId === session.userId ? <span className="font-normal text-muted-foreground"> {t('you')}</span> : null}
                    </span>
                    <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                      {member.email}, {t('joinedAt', { when: when(member.joinedAt, { dayOnly: true }) })}
                      {isAdmin && member.twoStep ? `, ${t('twoStepBadge')}` : null}
                    </span>
                  </div>
                </div>
                {isAdmin ? (
                  <div className="flex shrink-0 items-start gap-1 max-sm:justify-between">
                    <RoleForm key={`role-${key}`} named={named} {...held} />
                    <MemberMenu
                      key={`menu-${key}`}
                      self={member.userId === session.userId}
                      passwords={passwords}
                      twoStep={member.twoStep}
                      agents={member.agents}
                      {...held}
                    />
                  </div>
                ) : (
                  <span className="shrink-0 text-sm text-muted-foreground">{member.customRole?.name ?? t(`role_${member.role}`)}</span>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
