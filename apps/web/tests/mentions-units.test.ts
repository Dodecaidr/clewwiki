import { describe, expect, it } from 'vitest';

import { MAX_MENTIONS_PER_TEXT, mentionKey, mentionSyntax, parseMentions, splitMentions } from '@/lib/mentions/parse';
import { matchMentionable, mentionBeingTyped } from '@/lib/mentions/suggest';
import type { Mentionable } from '@/lib/mentions/suggest';
import { renderMarkdown } from '@/lib/pages/markdown';

describe('finding the names a text addresses', () => {
  it('reads both spellings, in the order they appear', () => {
    expect(parseMentions('@backend-agent can you check? cc @[Ada Lovelace], @docs_bot.v2')).toEqual([
      'backend-agent',
      'Ada Lovelace',
      'docs_bot.v2',
    ]);
  });

  it('counts a name once however it is cased or spaced', () => {
    expect(parseMentions('@[Ada  Lovelace] and @[ada lovelace] and @ADA')).toEqual(['Ada  Lovelace', 'ADA']);
    expect(mentionKey('  Ada   Lovelace ')).toBe('ada lovelace');
  });

  it('does not take an e-mail address or a double at for a mention', () => {
    expect(parseMentions('write to ada@example.com or see @@internal')).toEqual([]);
  });

  it('leaves the trailing punctuation of a sentence out of the name', () => {
    expect(parseMentions('Thanks @backend-agent. And @gateway-bot, too - (@ops)')).toEqual([
      'backend-agent',
      'gateway-bot',
      'ops',
    ]);
  });

  it('skips code, fenced or inline', () => {
    const text = ['```java', '@Override', 'public void run() {}', '```', 'Use `@Inject` here, @reviewer.'].join('\n');
    expect(parseMentions(text)).toEqual(['reviewer']);
    expect(parseMentions('~~~\n@hidden\n~~~\n@shown')).toEqual(['shown']);
  });

  it('stops at the cap, so a wall of names is not a broadcast', () => {
    const many = Array.from({ length: 25 }, (_value, index) => `@agent-${index}`).join(' ');
    expect(parseMentions(many)).toHaveLength(MAX_MENTIONS_PER_TEXT);
  });

  it('refuses a bracketed name that runs on', () => {
    expect(parseMentions(`@[${'x'.repeat(101)}]`)).toEqual([]);
    expect(parseMentions('@[line\nbreak]')).toEqual([]);
  });

  it('spells a name the way it has to be written', () => {
    expect(mentionSyntax('backend-agent')).toBe('@backend-agent');
    expect(mentionSyntax('Ada Lovelace')).toBe('@[Ada Lovelace]');
    expect(mentionSyntax('Илья')).toBe('@Илья');
    expect(parseMentions(mentionSyntax('Илья'))).toEqual(['Илья']);
  });
});

describe('names in any alphabet and as the editor saves them', () => {
  it('reads a one-word name that is not Latin', () => {
    expect(parseMentions('@Илья, глянь? И @Žofie тоже. почта@пример.рф')).toEqual(['Илья', 'Žofie']);
  });

  it('reads what the visual editor escapes in Markdown', () => {
    expect(parseMentions('@\\[Ada Lovelace\\] and @docs\\_bot')).toEqual(['Ada Lovelace', 'docs_bot']);
  });

  it('loses nothing when it cuts a text up', () => {
    const text = 'Hi @[Ada Lovelace], ask @ops. a@b.c';
    const parts = splitMentions(text);
    expect(parts.map((part) => part.text).join('')).toBe(text);
    expect(parts.flatMap((part) => part.name ?? [])).toEqual(['Ada Lovelace', 'ops']);
  });
});

describe('names in a text without spaces', () => {
  it('finds a name right after a character and ends it where the characters begin again', () => {
    expect(parseMentions('担当@Danaさんに確認')).toEqual(['Dana']);
    expect(parseMentions('请@backend-agent检查')).toEqual(['backend-agent']);
    expect(parseMentions('請@[山田太郎]確認')).toEqual(['山田太郎']);
  });

  it('brackets a name written in such characters, and still knows an address', () => {
    expect(mentionSyntax('山田太郎')).toBe('@[山田太郎]');
    expect(parseMentions('連絡先はdana@example.comです')).toEqual([]);
    expect(mentionBeingTyped('担当@Da', 5)).toEqual({ from: 2, query: 'Da' });
  });
});

describe('offering names while one is typed', () => {
  const people: Mentionable[] = ['Grace Hopper', 'Ada Lovelace', 'docs-ada', 'Canada desk'].map((name) => ({
    type: 'user',
    id: name,
    name,
    mention: mentionSyntax(name),
  }));

  it('puts the names that begin that way first', () => {
    expect(matchMentionable(people, 'ada').map((entry) => entry.name)).toEqual(['Ada Lovelace', 'docs-ada', 'Canada desk']);
    expect(matchMentionable(people, 'ada l').map((entry) => entry.name)).toEqual(['Ada Lovelace']);
    expect(matchMentionable(people, '')).toHaveLength(4);
    expect(matchMentionable(people, 'zz')).toEqual([]);
  });

  it('knows an unfinished mention from an address and from a finished one', () => {
    expect(mentionBeingTyped('Ask @ad', 7)).toEqual({ from: 4, query: 'ad' });
    expect(mentionBeingTyped('Ask @', 5)).toEqual({ from: 4, query: '' });
    expect(mentionBeingTyped('Ask @[Ada Lo', 12)).toEqual({ from: 4, query: 'Ada Lo' });
    expect(mentionBeingTyped('ada@example', 11)).toBeNull();
    expect(mentionBeingTyped('@[Ada Lovelace] ok', 18)).toBeNull();
    expect(mentionBeingTyped('@ada\nnext', 9)).toBeNull();
  });
});

describe('mentions on a rendered page', () => {
  const linker = (name: string) => (mentionKey(name) === 'ada lovelace' ? '/people/user/a1' : null);

  it('links a name that is somebody’s and leaves the rest as typed', async () => {
    const html = await renderMarkdown('Ask @[Ada Lovelace] or @\\[Ada Lovelace\\], not @ghost.\n\n`@[Ada Lovelace]`', undefined, undefined, null, linker);
    expect(html.match(/href="\/people\/user\/a1"/g)).toHaveLength(2);
    expect(html).toContain('not @ghost.');
    expect(html).toContain('<code>@[Ada Lovelace]</code>');
  });
});
