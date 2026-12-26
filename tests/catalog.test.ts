import { describe, expect, it } from 'vitest';
import type { ActionRule } from '../src/api/types';
import { BUILTIN } from '../src/catalog/builtin';
import { Catalog } from '../src/catalog/catalog';
import { fingerprint } from '../src/catalog/fingerprint';
import { textFingerprint } from '../src/catalog/plain-text';
import { checkRule } from '../src/catalog/validate';
import { buildValue, isValued } from '../src/states/values';

const names = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, id]));
const vocabulary = {
  attributes: names('str', 'spd', 'int', 'wil', 'awa', 'pre'),
  damageTypes: names('vital', 'energy', 'impact', 'keen', 'spirit'),
};
const prone: ActionRule = { applies: [{ status: 'prone', target: 'targets', on: 'hit' }] };
const move: ActionRule = { movement: { distance: { feet: 10 } } };

describe('catalogue', () => {
  const builtin = { [fingerprint('essai')]: prone };

  it('trouve la liste intégrée par empreinte, et rien pour un inconnu', () => {
    const catalog = new Catalog(builtin);
    expect(catalog.find('essai', '')).toEqual({ ...prone, from: 'builtin' });
    expect(catalog.find('autre', '')).toBeNull();
  });

  it('préfère l’entrée d’un module ; la dernière inscrite l’emporte', () => {
    const catalog = new Catalog(builtin);
    catalog.register('a', { essai: move, autre: prone });
    expect(catalog.find('essai', '')).toEqual({ ...move, from: 'module' });
    catalog.register('b', { essai: {} });
    expect(catalog.find('essai', '')).toEqual({ from: 'module' });
    expect(catalog.find('autre', '')).toEqual({ ...prone, from: 'module' });
  });

  it('choisit par le texte entre des objets de même identifiant ; à défaut, la première règle', () => {
    const known = textFingerprint('<p>Un  Texte</p>').slice(0, 12);
    const catalog = new Catalog({
      [fingerprint('partage')]: [{}, { texts: [known], ...prone }],
    });
    catalog.register('a', { essai: [move, { texts: [known], ...prone }] });
    expect(catalog.find('essai', 'un texte')).toMatchObject(prone);
    expect(catalog.find('essai', 'autre')).toMatchObject(move);
    expect(catalog.find('partage', '<b>UN texte</b>')).toMatchObject(prone);
    // Un texte inconnu de la liste intégrée : elle ne dit rien, le repli peut parler.
    expect(catalog.find('partage', 'autre')).toBeNull();
  });

  it('garde ses données : ni l’appelant ni le module ne les changent après coup', () => {
    const given = structuredClone(prone);
    const catalog = new Catalog({});
    catalog.register('a', { essai: given });
    given.applies!.length = 0;
    catalog.find('essai', '')!.applies!.length = 0;
    expect(catalog.find('essai', '')).toMatchObject(prone);
  });

  it('tient de la liste intégrée la permission et l’offre dont un module ne dit rien', () => {
    const given: ActionRule = { ...prone, allowedWhile: ['unconscious'] };
    const catalog = new Catalog({ [fingerprint('essai')]: given });
    catalog.register('a', { essai: move });
    expect(catalog.find('essai', '')).toEqual({
      ...move,
      allowedWhile: ['unconscious'],
      from: 'module',
    });
    catalog.register('a', { essai: { allowedWhile: [], offers: [{ rule: 'life.return' }] } });
    expect(catalog.find('essai', '')).toEqual({
      allowedWhile: [],
      offers: [{ rule: 'life.return' }],
      from: 'module',
    });
  });

  it('refuse une entrée mal écrite, en disant où, sans rien inscrire', () => {
    const catalog = new Catalog({});
    const bad = (rule: unknown) => () =>
      catalog.register('a', { bon: move, essai: rule as ActionRule });
    expect(bad({ applies: [{ ...prone.applies![0], status: 'inconnu' }] })).toThrow(
      'catalog.register(a): essai[0]: applies[0] needs a known status',
    );
    expect(bad([])).toThrow('no entry');
    expect(bad(null)).toThrow('must be an object');
    expect(bad({ movement: { ask: true } })).toThrow('movement.distance');
    expect(bad({ movement: { distance: { rate: 2 } } })).toThrow('movement.distance');
    expect(bad({ cost: { type: 'xyz' } })).toThrow('cost.type');
    expect(bad({ texts: ['court'] })).toThrow('texts');
    expect(bad({ requires: { has: ['inconnu'] } })).toThrow('requires.has');
    expect(bad({ requires: { targets: { lacks: 'prone' } } })).toThrow('requires.targets.lacks');
    expect(bad({ requires: { targets: ['prone'] } })).toThrow('requires.targets must be');
    expect(bad({ allowedWhile: 'unconscious' })).toThrow('allowedWhile');
    expect(bad({ offers: [{ rule: 'health.zero' }] })).toThrow('offers');
    expect(bad({ offers: [{ rule: 'life.return', talent: '' }] })).toThrow('offers');
    expect(bad({ removes: [{ status: 'prone' }] })).toThrow('removes');
    const effect = { target: 'self', on: 'use', name: 'Essai' };
    expect(bad({ applies: [{ ...effect, duration: { expiry: 'jamais' } }] })).toThrow('duration');
    expect(bad({ applies: [{ ...effect, changes: { speed: [{ kind: 'x' }] } }] })).toThrow(
      'invalid changes',
    );
    expect(catalog.find('bon', '')).toBeNull();
    catalog.register('a', { essai: { applies: [effect as never] } });
    expect(catalog.find('essai', '')).toMatchObject({ applies: [effect] });
  });
});

describe('liste intégrée', () => {
  const rules = Object.values(BUILTIN).flat();

  it('ne contient que des empreintes : aucun identifiant ni texte d’un livre', () => {
    expect(Object.keys(BUILTIN).filter((key) => !/^[0-9a-f]{64}$/.test(key))).toEqual([]);
    const named = rules.flatMap(({ applies = [] }) => applies).filter((effect) => effect.name);
    expect(named).toEqual([]);
    const talents = rules
      .flatMap(({ offers = [] }) => offers)
      .flatMap((offer) => offer.talent ?? []);
    expect(talents.filter((talent) => !/^[0-9a-f]{64}$/.test(talent))).toEqual([]);
  });

  it('dit les actions permises sous Unconscious et celles qui proposent le retour à la vie', () => {
    expect(rules.filter(({ allowedWhile }) => allowedWhile?.includes('unconscious'))).toHaveLength(
      2,
    );
    expect(rules.filter(({ offers }) => offers?.length)).toHaveLength(2);
  });

  it('est bien écrite, valeurs comprises', () => {
    for (const [key, given] of Object.entries(BUILTIN)) {
      const list = Array.isArray(given) ? given : [given];
      list.forEach((rule) => checkRule(rule, key));
      // Une règle qui n'est pas la première ne sert que par son texte.
      expect(list.slice(1).every(({ texts }) => texts?.length)).toBe(true);
    }
    for (const { status, value } of rules.flatMap(({ applies = [] }) => applies)) {
      if (isValued(status!)) expect(buildValue(status, value, vocabulary)).not.toBeNull();
      else expect(value).toBeUndefined();
    }
  });

  it('pose Braced à l’usage de Brace', () => {
    expect(new Catalog(BUILTIN).find('brace', '')).toEqual({
      applies: [{ status: 'braced', target: 'self', on: 'use' }],
      from: 'builtin',
    });
  });
});
