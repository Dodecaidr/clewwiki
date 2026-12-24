import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { chartExampleBlock } from '@clewwiki/content/chart';
import { MERMAID_TEMPLATES } from '@clewwiki/content/mermaid';

import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { getSessionContext } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('guide');
  return { title: t('title') };
}

/**
 * A block of a guide section. Paragraph and list texts are message keys under
 * `guide.<section>`; `code` blocks are shown verbatim through `t.raw`, so an
 * example is never run through the message formatter. `sample` blocks are
 * examples taken from the content rules themselves — a chart example is the
 * schema's own example — so the guide cannot show something the server refuses.
 */
type Block =
  | { type: 'p'; key: string }
  | { type: 'ul'; keys: string[] }
  | { type: 'code'; key: string }
  | { type: 'sample'; value: string };

interface Section {
  id: string;
  blocks: Block[];
}

const p = (key: string): Block => ({ type: 'p', key });
const ul = (...keys: string[]): Block => ({ type: 'ul', keys });
const code = (key: string): Block => ({ type: 'code', key });
const sample = (value: string): Block => ({ type: 'sample', value });

const CALLOUT_SAMPLE = '> [!NOTE]\n> Claims expire after ten minutes unless renewed.\n\n> [!WARNING]\n> Deleting a page removes everything below it.';
const TABLE_SAMPLE = '| Endpoint | Method | p95 (ms) |\n| :--- | :---: | ---: |\n| /api/v1/pages | GET | 42 |\n| /api/v1/pages/{id} | PATCH | 180 |';
const SEQUENCE_TEMPLATE = MERMAID_TEMPLATES.find((template) => template.id === 'sequence');

const SECTIONS: Section[] = [
  {
    id: 'what',
    blocks: [p('p1'), p('p2'), ul('kindTechnical', 'kindHuman'), p('p3'), p('p4')],
  },
  {
    id: 'spaces',
    blocks: [
      p('p1'),
      ul('space', 'section', 'page'),
      p('p2'),
      ul('structureOne', 'structureSections', 'structurePairs'),
      code('example'),
      p('p3'),
      p('p4'),
      p('p5'),
    ],
  },
  {
    id: 'writing',
    blocks: [
      p('p1'),
      ul('parent', 'titleField', 'segment', 'kind', 'body'),
      p('p2'),
      code('mermaidExample'),
      p('p3'),
      p('p4'),
      p('p5'),
      p('p6'),
      p('p7'),
    ],
  },
  {
    id: 'formatting',
    blocks: [
      p('p1'),
      ul('editorVisual', 'editorSlash', 'editorPaste', 'editorFaithful'),
      p('p2'),
      sample(CALLOUT_SAMPLE),
      p('p3'),
      sample(TABLE_SAMPLE),
      p('p4'),
      sample(`\`\`\`mermaid\n${SEQUENCE_TEMPLATE?.source ?? ''}\n\`\`\``),
      p('p5'),
      sample(chartExampleBlock('bar')),
      p('p6'),
      p('p7'),
      p('p8'),
    ],
  },
  {
    id: 'rules-and-skills',
    blocks: [p('p1'), p('p2'), p('p3'), code('install'), p('p4'), p('p5'), p('p6')],
  },
  {
    id: 'discussions',
    blocks: [p('p1'), p('p2'), p('p3'), p('p4'), p('p5'), p('p6')],
  },
  {
    id: 'editing-together',
    blocks: [p('p1'), p('p2'), p('p3'), p('p4'), p('p5'), p('p6')],
  },
  {
    id: 'reviews',
    blocks: [p('p1'), p('p2'), p('p3'), p('p4'), p('p5'), p('p6'), p('p7')],
  },
  {
    id: 'import',
    blocks: [p('p1'), p('p2'), p('p3'), p('p4'), p('p5'), p('p6')],
  },
  {
    id: 'claims',
    blocks: [p('p1'), p('p2'), p('p3'), p('p4'), p('p5'), p('p6')],
  },
  {
    id: 'anchors',
    blocks: [p('p1'), p('p2'), p('p3'), ul('fresh', 'stale', 'moved', 'lost'), p('p4'), p('p5')],
  },
  {
    id: 'tokens',
    blocks: [
      p('p1'),
      p('p2'),
      ul('scopeIdentity', 'scopePagesRead', 'scopePagesWrite', 'scopePagesDelete', 'scopeSpaces', 'scopeAudit'),
      p('p3'),
      p('p4'),
      p('pSpaces'),
      p('p5'),
      ul('comboRead', 'comboWrite', 'comboCi'),
      p('p6'),
    ],
  },
  {
    id: 'roles',
    blocks: [p('p1'), ul('admin', 'editor'), p('p2'), p('p3'), p('pSso'), p('pRestricted')],
  },
  {
    id: 'two-step',
    blocks: [p('p1'), p('p2'), ul('codes', 'newPhone', 'lost', 'noPhone', 'sso', 'required')],
  },
  {
    id: 'api',
    blocks: [p('p1'), ul('health', 'me', 'spaces', 'pages', 'claims', 'presence', 'search'), p('p2')],
  },
  {
    id: 'more',
    blocks: [ul('search', 'export', 'audit')],
  },
];

function inlineLink(href: string) {
  function GuideLink(chunks: ReactNode) {
    return (
      <Link href={href} className="tlink hover:text-foreground">
        {chunks}
      </Link>
    );
  }
  return GuideLink;
}

const richTags = {
  code: (chunks: ReactNode) => (
    <code className="bg-muted [overflow-wrap:anywhere] px-1 py-0.5 font-mono text-[0.85em]">{chunks}</code>
  ),
  strong: (chunks: ReactNode) => <strong className="font-semibold text-foreground">{chunks}</strong>,
  spacesLink: inlineLink('/'),
  presenceLink: inlineLink('/presence'),
  tokensLink: inlineLink('/tokens'),
  connectLink: inlineLink('/connect'),
};

/**
 * The in-app guide: what clewwiki is and how each part of it works, written
 * for someone opening it for the first time. All text comes from the message
 * files, so it reads in the interface language.
 */
export default async function GuidePage() {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('guide');

  return (
    <div className="grid gap-8">
      <PageHead title={t('title')} lead={t('intro')} />

      <nav aria-label={t('tocTitle')} className="grid gap-3">
        <p className="font-semibold">
          {t('tocTitle')}
        </p>
        <ol className="list-decimal gap-x-10 pl-6 sm:columns-2 [&>li]:py-1">
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="tlink">
                {t(`${section.id}.title`)}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {SECTIONS.map((section) => (
        <Section key={section.id} id={section.id} className="scroll-mt-20" title={t(`${section.id}.title`)}>
          <div className="grid max-w-[44rem] grid-cols-1 gap-4">
            {section.blocks.map((block, index) => {
              if (block.type === 'p') {
                return <p key={index}>{t.rich(`${section.id}.${block.key}`, richTags)}</p>;
              }
              if (block.type === 'ul') {
                return (
                  <ul key={index} className="grid list-disc gap-1.5 pl-5">
                    {block.keys.map((key) => (
                      <li key={key}>{t.rich(`${section.id}.${key}`, richTags)}</li>
                    ))}
                  </ul>
                );
              }
              return (
                <pre
                  key={index}
                  className="overflow-x-auto bg-muted p-4 font-mono text-sm"
                >
                  {block.type === 'sample' ? block.value : String(t.raw(`${section.id}.${block.key}`))}
                </pre>
              );
            })}
          </div>
        </Section>
      ))}
    </div>
  );
}
