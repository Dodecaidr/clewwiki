'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { PageHead } from '@/components/page-head';
import { CopyBlock } from '@/components/copy-block';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { htmlLang, locales } from '@/i18n/locale';
import type { Locale } from '@/i18n/locale';
import type { AgentHost, ConnectSnippet } from '@/lib/connect/snippets';

export interface SkillsSetup {
  /** The spaces the reader can reach, so the command can name a real one. */
  spaceKeys: string[];
  /** Built per space key, so switching the picker does not go to the server. */
  install: Record<string, string>;
  list: Record<string, string>;
}

export interface HostSetup {
  host: AgentHost;
  snippets: ConnectSnippet[];
  /** The onboarding prompt for this host, in each language the page offers. */
  prompts: Record<Locale, string>;
}

function code(chunks: ReactNode) {
  return <code className="bg-muted px-1 py-0.5 font-mono text-[0.85em]">{chunks}</code>;
}

function strong(chunks: ReactNode) {
  return <strong className="font-semibold">{chunks}</strong>;
}

/** One of a few, side by side; many of them wrap. */
function ToggleGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  renderLabel,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  renderLabel: (value: T) => string;
}) {
  return (
    <div role="group" aria-label={label} className="seg w-fit max-sm:flex-wrap">
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {renderLabel(option)}
        </button>
      ))}
    </div>
  );
}

export function ConnectWizard({
  baseUrl,
  httpEnabled,
  hosts,
  testCommand,
  skills,
  mayConnect,
}: {
  baseUrl: string;
  httpEnabled: boolean;
  hosts: HostSetup[];
  testCommand: string;
  skills: SkillsSetup;
  mayConnect: boolean;
}) {
  const t = useTranslations('connect');
  const [host, setHost] = useState<AgentHost>('claude-code');
  const [promptLocale, setPromptLocale] = useState<Locale>(useLocale() as Locale);
  const [spaceKey, setSpaceKey] = useState<string>(skills.spaceKeys[0] ?? 'KEY');

  const setup = hosts.find((entry) => entry.host === host) ?? hosts[0];
  if (!setup) return null;

  const operatorSnippet = setup.snippets.find((snippet) => snippet.id === 'operator-enable-http');
  const hostSnippets = setup.snippets.filter((snippet) => snippet.id !== 'operator-enable-http');

  return (
    <div>
      <PageHead title={t('title')} lead={t('intro')}>
        <p className="mt-3 text-muted-foreground">
          {t.rich('instanceUrl', { url: baseUrl, code })}
        </p>
      </PageHead>

      <Alert className="mb-10">
        <p className="font-semibold">{t('warningTitle')}</p>
        <p>{t.rich('warningBody', { code })}</p>
      </Alert>

      <Section title={`${1}. ${t('step1Title')}`} note={<p>{t('step1Intro')}</p>}>
        <div className="grid grid-cols-1 gap-3">
          <p>
            {t.rich(mayConnect ? 'step1Admin' : 'step1Editor', {
              link: (chunks) => (
                <Link href="/tokens?preset=write" className="tlink">
                  {chunks}
                </Link>
              ),
            })}
          </p>
          <div className="grid grid-cols-1 gap-1">
            <p>{t.rich('step1Scopes', { strong })}</p>
            <p className="text-sm text-muted-foreground">{t('step1ScopesHint')}</p>
            <p className="text-sm text-muted-foreground">{t('step1Parallel')}</p>
          </div>
          <p className="text-muted-foreground">{t.rich('step1Env', { code, strong })}</p>
          <p className="text-sm text-muted-foreground">{t('step1NeverAsked')}</p>
        </div>
      </Section>

      <Section title={`${2}. ${t('step2Title')}`} note={<p>{t('step2Intro')}</p>}>
        <div className="grid grid-cols-1">
          <ToggleGroup
            label={t('step2Title')}
            options={hosts.map((entry) => entry.host)}
            value={host}
            onChange={setHost}
            renderLabel={(value) => t(`host.${value}`)}
          />
        </div>
      </Section>

      <Section title={`${3}. ${t('step3Title')}`} note={<p>{t(`hostIntro.${host}`)}</p>}>
        <div className="grid grid-cols-1 gap-5">
          {!httpEnabled ? (
            <Alert className="grid grid-cols-1 gap-2">
              <p>{t.rich('httpDisabled', { code })}</p>
              {operatorSnippet ? (
                <CopyBlock code={operatorSnippet.code} label={t('snippet.operator-enable-http.title')} />
              ) : null}
            </Alert>
          ) : null}

          {hostSnippets.map((snippet) => (
            <div key={snippet.id} className="grid grid-cols-1 gap-1.5">
              <CopyBlock code={snippet.code} label={t(`snippet.${snippet.id}.title`)} />
              <p className="text-sm text-muted-foreground">
                {t.rich(`snippet.${snippet.id}.note`, { code })}
              </p>
            </div>
          ))}

          <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-5">
            <p className="font-semibold">{t('testTitle')}</p>
            <p className="text-sm text-muted-foreground">{t.rich('testHint', { code })}</p>
            <CopyBlock code={testCommand} />
          </div>
        </div>
      </Section>

      {/* Skills are installed on disk, so this step is a command a person runs
          rather than anything the agent can do for itself. */}
      <Section title={`${4}. ${t('stepSkillsTitle')}`} note={<p>{t('stepSkillsIntro')}</p>}>
        <div className="grid grid-cols-1 gap-3">
          {skills.spaceKeys.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('stepSkillsNoSpaces')}</p>
          ) : skills.spaceKeys.length > 1 ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">{t('stepSkillsSpace')}</span>
              <ToggleGroup
                label={t('stepSkillsSpace')}
                options={skills.spaceKeys}
                value={spaceKey}
                onChange={setSpaceKey}
                renderLabel={(value) => value}
              />
            </div>
          ) : null}
          <CopyBlock code={skills.install[spaceKey] ?? skills.install.KEY ?? ''} wrap />
          <p className="text-sm text-muted-foreground">{t('stepSkillsHint')}</p>
          <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-5">
            <p className="text-sm text-muted-foreground">{t('stepSkillsList')}</p>
            <CopyBlock code={skills.list[spaceKey] ?? skills.list.KEY ?? ''} wrap />
          </div>
        </div>
      </Section>

      <Section title={`${5}. ${t('step4Title')}`} note={<p>{t('step4Intro')}</p>}>
        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">{t('promptLanguage')}</span>
            <ToggleGroup
              label={t('promptLanguage')}
              options={locales}
              value={promptLocale}
              onChange={setPromptLocale}
              renderLabel={(value) => t(`promptLocale.${value}`)}
            />
          </div>
          <div lang={htmlLang(promptLocale)}>
            <CopyBlock code={setup.prompts[promptLocale]} wrap />
          </div>
          <p className="text-sm text-muted-foreground">{t('step4Note')}</p>
        </div>
      </Section>

      {/* Once connected, people ask "what do I type to make it read or update
          the wiki?". The answer is a sentence, not a tool name: the agent
          already knows the tools from the prompt above. */}
      <Section title={`${6}. ${t('stepDailyTitle')}`} note={<p>{t('stepDailyIntro')}</p>}>
        <div className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-1 gap-1.5">
            <p className="font-semibold">{t('dailyReadTitle')}</p>
            <CopyBlock code={t('dailyRead', { space: spaceKey })} wrap />
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <p className="font-semibold">{t('dailyUpdateTitle')}</p>
            <CopyBlock code={t('dailyUpdate', { space: spaceKey })} wrap />
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <p className="font-semibold">{t('dailyTasksTitle')}</p>
            <CopyBlock code={t('dailyTasks', { space: spaceKey })} wrap />
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <p className="font-semibold">{t('dailyDiscussTitle')}</p>
            <CopyBlock code={t('dailyDiscuss', { space: spaceKey })} wrap />
          </div>
          {host === 'claude-code' ? (
            <div className="grid grid-cols-1 gap-1.5">
              <p className="font-semibold">{t('dailySlashTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('dailySlashHint')}</p>
              <CopyBlock
                code={[
                  'mkdir -p .claude/commands',
                  "cat > .claude/commands/wiki-update.md <<'EOF'",
                  t('dailyUpdate', { space: spaceKey }),
                  '',
                  '$ARGUMENTS',
                  'EOF',
                  "cat > .claude/commands/wiki-read.md <<'EOF'",
                  t('dailyRead', { space: spaceKey }),
                  '',
                  '$ARGUMENTS',
                  'EOF',
                ].join('\n')}
                wrap
              />
            </div>
          ) : null}
        </div>
      </Section>
    </div>
  );
}
