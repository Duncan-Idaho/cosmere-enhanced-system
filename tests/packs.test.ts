import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../lang/en.json';
import { fingerprint } from '../src/catalog/fingerprint';
import { checkRule } from '../src/catalog/validate';
import { ACTIONS } from '../src/foundry/actions';
import { DEFINITIONS } from '../src/states/definitions';

interface Doc {
  _id: string;
  _key: string;
  name: string;
  system: { id: string; description: { value: string } };
  flags: Record<string, { action?: object } | undefined>;
  effects: {
    transfer: boolean;
    duration: { expiry: string };
    flags: Record<string, object>;
  }[];
}

const folder = new URL('../packs-src/actions/', import.meta.url);
const items = readdirSync(folder).map(
  (file) => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as Doc,
);
const byId = Object.fromEntries(items.map((item) => [item.system.id, item]));

describe('le pack d’actions', () => {
  it('a les trois actions, chacune avec son nom anglais et un identifiant de document', () => {
    expect(Object.keys(byId).sort()).toEqual(Object.keys(ACTIONS).sort());
    for (const [id, key] of Object.entries(ACTIONS)) {
      const item = byId[id]!;
      expect(item._id).toHaveLength(16);
      expect(item._key).toBe(`!items!${item._id}`);
      expect(item.name).toBe(en.CES.Pack[key].Name);
      expect(item.system.description.value).toBe(en.CES.Pack[key].Description);
    }
  });

  it('écrit des règles lisibles', () => {
    for (const item of items) {
      const rule = item.flags['cosmere-enhanced-system']!.action;
      expect(() => checkRule(rule, item.name)).not.toThrow();
    }
  });

  it('« Se relever » : un effet de vitesse jusqu’au prochain tour, dans les deux formes de durée', () => {
    const [effect] = byId['ces-stand-up']!.effects;
    expect(effect!.transfer).toBe(false);
    expect(effect!.duration.expiry).toBe('turnStart');
    expect(effect!.flags['cosmere-enhanced-system']).toEqual({
      apply: { target: 'self', on: 'use' },
      duration: { value: null, units: 'seconds', expiry: 'turnStart' },
    });
  });

  it('« Reprendre conscience » est permise à un Unconscious', () => {
    const [only] = DEFINITIONS.unconscious.changes.actions!.map((change) => change.only);
    expect(only).toContain(fingerprint('ces-regain-consciousness'));
  });
});
