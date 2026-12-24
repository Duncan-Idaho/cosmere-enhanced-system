import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Texts = { [key: string]: string | Texts };

const keys = (texts: Texts, prefix = ''): string[] =>
  Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'string' ? [prefix + key] : keys(value, `${prefix}${key}.`),
  );

const read = (lang: string) =>
  JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), 'utf8')) as Texts;

describe('textes', () => {
  it('ont les mêmes clés en anglais et en français', () => {
    expect(keys(read('fr')).sort()).toEqual(keys(read('en')).sort());
  });
});
