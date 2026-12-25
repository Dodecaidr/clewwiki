import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import en from '../messages/en.json';
import es from '../messages/es.json';
import ja from '../messages/ja.json';
import ru from '../messages/ru.json';
import zh from '../messages/zh.json';
import { locales } from '@/i18n/locale';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.set(path, value);
    } else {
      for (const [nested, text] of flatten(value, path)) out.set(nested, text);
    }
  }
  return out;
}

const messages = { en, es, ja, ru, zh };
const catalogs = Object.fromEntries(locales.map((locale) => [locale, flatten(messages[locale] as Tree)])) as Record<
  (typeof locales)[number],
  Map<string, string>
>;

/** The names of the values a message is given, and the tags it puts around words. */
const valuesOf = (text: string): string[] => {
  // The words of a plural stand in braces too: `one {Page} other {Pages}`.
  const found = [...text.matchAll(/(?<!(?:=\d+|one|few|many|other)\s*)\{\s*([A-Za-z]\w*)\s*[,}]|<(\w+)[^>]*>/g)];
  return [...new Set(found.map(([, value, tag]) => value ?? `<${tag}>`))].sort();
};

describe('message catalogs', () => {
  it.each(locales)('%s has exactly the keys of en', (locale) => {
    const keys = [...catalogs.en.keys()];
    expect(keys.filter((key) => !catalogs[locale].has(key))).toEqual([]);
    expect([...catalogs[locale].keys()].filter((key) => !catalogs.en.has(key))).toEqual([]);
  });

  it.each(['es', 'ja', 'zh'] as const)('%s puts the same values and tags into every message', (locale) => {
    const different = [...catalogs.en].filter(([key, text]) => valuesOf(text).join() !== valuesOf(catalogs[locale].get(key) ?? '').join());
    expect(different.map(([key]) => key)).toEqual([]);
  });

  it.each(Object.keys(catalogs) as (keyof typeof catalogs)[])('%s has no empty strings', (locale) => {
    const empty = [...catalogs[locale].entries()]
      .filter(([, value]) => value.trim() === '')
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it.each(Object.keys(catalogs) as (keyof typeof catalogs)[])(
    '%s messages are all valid ICU syntax',
    (locale) => {
      const invalid: string[] = [];
      const t = createTranslator({
        locale,
        messages: messages[locale] as typeof en,
        onError: (error) => {
          // Missing values and tag handlers are expected here; a message the
          // parser cannot read is not, because it renders as its key.
          if (error.code === 'INVALID_MESSAGE') invalid.push(error.message);
        },
      });
      const translate = t as unknown as { rich: (key: string, values: Record<string, unknown>) => unknown };
      for (const key of catalogs[locale].keys()) {
        translate.rich(key, {});
      }
      expect(invalid).toEqual([]);
    },
  );

  it('keeps the attribution line identical in every locale', () => {
    for (const locale of locales) expect(catalogs[locale].get('common.attribution')).toBe(catalogs.en.get('common.attribution'));
    expect(catalogs.en.get('common.attribution')).toBe(
      'clewwiki — created by Dodecaidr (https://dodecaidr.pro)',
    );
  });
});
