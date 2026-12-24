import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ArchiveSpaceForm } from './archive-form';
import { DiscussionSettingsForm } from './discussions-form';
import { RepositoryForm } from './repository-form';
import { RulesForm } from './rules-form';
import { SpaceDetailsForm } from './space-form';
import { WebhookForm } from './webhook-form';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { readWebhook } from '@/lib/webhooks/service';
import { loginHref } from '@/lib/login-href';
import { readDiscussionPolicy } from '@/lib/discussions/retention';
import { getPageTree } from '@/lib/pages/service';
import { readRepositorySettings } from '@/lib/repository/settings';
import { canManageSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { flattenTree } from '@/lib/spaces/tree';
import { spaceHref, spaceImportHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { SpaceAccessForm } from './access-form';
import { listSpaceMembers, listWorkspacePeople } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('spaces');
  return { title: t('settingsTitle') };
}

/**
 * Space settings, for an administrator: what the space is called and how it
 * introduces itself, which page is its home, which repository its anchors are
 * checked against, and whether it is archived. The key is shown, not edited.
 *
 * The repository token itself is never entered here — the field takes the
 * *name* of an environment variable the operator has set on the process. A
 * credential typed into a form ends up in the database, in backups, and in
 * every response that carries settings; a variable name ends up in none.
 */
export default async function SpaceSettingsPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('spaces');
  const tr = await getTranslations('repository');
  const trules = await getTranslations('rules');
  const timp = await getTranslations('imports');
  const twh = await getTranslations('webhook');
  const tdis = await getTranslations('discussions');

  if (!canManageSpace(session, space.id)) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('settingsTitle')} />
        <Alert tone="info">{t('adminOnly')}</Alert>
      </div>
    );
  }

  // Names and e-mail addresses: loaded only once it is known an administrator is asking.
  const [people, members] = await Promise.all([
    listWorkspacePeople(session.workspace.id),
    listSpaceMembers(session.workspace.id, space.id),
  ]);

  const repository = readRepositorySettings(space.settings);
  const webhook = await readWebhook(space.id);
  const policy = readDiscussionPolicy(space.settings);
  const pages = flattenTree(await getPageTree(session.workspace.id, space.id));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead
        title={t('settingsTitle')}
        crumbsLabel={t('breadcrumbLabel')}
        crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('settingsTitle') }]}
      >
        <p className="mt-4 text-sm text-muted-foreground">{t('keyFixed', { key: space.key })}</p>
        <nav aria-label={t('settingsParts')} className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
          {(
            [
              ['access', t('accessHeading')],
              ['discussions', tdis('settingsHeading')],
              ['webhook', twh('heading')],
              ['rules', trules('settingsHeading')],
              ...(session.role === 'admin' ? [['repository', tr('formHeading')]] : []),
            ] as [string, string][]
          ).map(([id, name]) => (
            <a key={id} href={`#${id}`} className="tlink py-1.5">
              {name}
            </a>
          ))}
        </nav>
      </PageHead>

      <Section title={t('detailsHeading')}>
        <SpaceDetailsForm
          spaceKey={space.key}
          pages={pages}
          initial={{
            name: space.name,
            description: space.description,
            icon: space.icon ?? '',
            homePageId: space.homePageId ?? '',
          }}
        />
      </Section>

      <Section id="access" className="scroll-mt-20" title={t('accessHeading')} note={<p>{t('accessIntro')}</p>}>
        <SpaceAccessForm
          spaceKey={space.key}
          everyone={space.restricted ? 'none' : space.defaultRole}
          people={people.map((person) => ({
            userId: person.userId,
            name: person.name,
            email: person.email,
            workspaceRole: person.workspaceRole,
            role: members.find((member) => member.userId === person.userId)?.role ?? 'none',
          }))}
        />
      </Section>

      <Section id="discussions" className="scroll-mt-20" title={tdis('settingsHeading')} note={<p>{tdis('settingsIntro')}</p>}>
        <DiscussionSettingsForm
          spaceKey={space.key}
          pages={pages}
          initial={{
            idleDays: policy.idleDays,
            retentionDays: policy.retentionDays,
            decisionsPageId: policy.decisionsPageId ?? '',
          }}
        />
      </Section>

      <Section id="webhook" className="scroll-mt-20" title={twh('heading')} note={<p>{twh('intro')}</p>}>
        <WebhookForm spaceKey={space.key} current={webhook} />
      </Section>

      <Section id="rules" className="scroll-mt-20" title={trules('settingsHeading')} note={<p>{trules('settingsIntro')}</p>}>
        <RulesForm
          spaceKey={space.key}
          pages={pages}
          rulesPageId={space.rulesPageId ?? ''}
          hasRules={space.rulesPageId !== null}
        />
      </Section>

      {/* Reached with credentials that belong to the instance, so it is for
          administrators of the workspace, not of the space. */}
      {session.role === 'admin' ? (
        <Section id="repository" className="scroll-mt-20" title={tr('formHeading')} note={<p>{tr('intro')} {tr('formIntro')}</p>}>
          <RepositoryForm
            spaceKey={space.key}
            initial={{
              url: repository?.url ?? '',
              defaultRef: repository?.default_ref ?? '',
              authTokenEnv: repository?.auth_token_env ?? '',
            }}
            labels={{
              url: tr('url'),
              urlHint: tr('urlHint'),
              ref: tr('ref'),
              refHint: tr('refHint'),
              tokenEnv: tr('tokenEnv'),
              tokenEnvHint: tr('tokenEnvHint'),
              save: tr('save'),
              test: tr('test'),
              saved: tr('saved'),
              testOk: tr('testOk'),
              testFailed: tr('testFailed'),
              errorForbidden: tr('errorForbidden'),
              errorValidation: tr('errorValidation'),
            }}
          />
        </Section>
      ) : null}

      <Section title={timp('title')} note={<p>{timp('settingsIntro')}</p>}>
        <Link
          href={spaceImportHref(space.key)}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {timp('openImport')}
        </Link>
      </Section>

      <Section title={space.archivedAt ? t('unarchiveHeading') : t('archiveHeading')} note={<p>{space.archivedAt ? t('unarchiveIntro') : t('archiveIntro')}</p>}>
        <ArchiveSpaceForm spaceKey={space.key} archived={space.archivedAt !== null} />
      </Section>
    </div>
  );
}
