import { describe, expect, it } from 'vitest';
import type { ActionRule } from '../src/api/types';
import { BUILTIN } from '../src/catalog/builtin';
import { Catalog, unlinked } from '../src/catalog/catalog';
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

  it('accepte une durée tirée des rangs, un maintien et le retrait de ce qu’une action a posé', () => {
    const rule: ActionRule = {
      applies: [
        {
          status: 'determined',
          target: 'self',
          on: 'use',
          duration: { value: { ranks: 'ath' }, units: 'rounds' },
        },
      ],
      removes: [{ status: 'slowed', from: 'self', by: 'autre' }],
      maintain: { cost: { type: 'fre' } },
    };
    const catalog = new Catalog({});
    catalog.register('module', { action: rule });
    expect(catalog.find('action', '')).toEqual({ ...rule, from: 'module' });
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
    expect(bad({ removes: [{ status: 'prone', from: 'self', by: '' }] })).toThrow('removes');
    expect(bad({ maintain: true })).toThrow('maintain');
    expect(bad({ maintain: { cost: { type: 'gratuit' } } })).toThrow('maintain.cost');
    const effect = { target: 'self', on: 'use', name: 'Essai' };
    expect(bad({ applies: [{ ...effect, duration: { expiry: 'jamais' } }] })).toThrow('duration');
    for (const value of [{}, { ranks: 2 }, { ranks: '' }]) {
      expect(bad({ applies: [{ ...effect, duration: { value } }] })).toThrow('duration');
    }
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
    // « Infusion » : le mot du socle, pas celui d’un livre.
    expect(named.filter(({ name }) => name !== 'Infusion')).toEqual([]);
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

  it('dit les états posés à la touche par huit actions d’adversaires (#65)', () => {
    const next = { duration: { value: 1, units: 'turns', expiry: 'turnEnd' } };
    const hit = (status: string, more = {}) => ({
      applies: [{ status, target: 'targets', on: 'hit', ...more }],
    });
    const vital = { value: { formula: '1d8', damageType: 'vital' } };
    expect(BUILTIN).toMatchObject({
      '497a48d99526cc76a56de9228b6cb400bd7282fb326a76aa419b5564a0a53923': [
        {},
        { texts: ['5756d65a9f19'], ...hit('slowed', { ...next, turnOf: 'origin' }) },
      ],
    });
    const whole = {
      efae9348547ab9f4a17b06e88255ed309b51207d688089d38d52ff409d0754c5: hit('afflicted', vital),
      '9ca811dc2aff0f0b9fe79fadef592e531dbcdbd61ed4c82f2137684ccbfb5185': hit('exhausted'),
      '1d110c9ad439c5c6135b6a7258819cb2a70c4634c0777b7c39cf4e890b336bbd': hit('disoriented', next),
      '713e640d21280d6cae939555c307d198d8108e3852666ec285b25dcb8529c16c': hit('restrained', next),
      '677beb58f8c052a05acdcfb4b7b62c8ce231351625a0b3452a18aac6fc3ee0fd': hit('prone'),
      b163f431840f7b2c0da0fcd4b15322879b417709b7a9a3b8cfcd93b269b78259: hit('prone'),
    };
    for (const [key, rule] of Object.entries(whole)) expect(BUILTIN[key]).toEqual(rule);
    // Identifiant partagé avec un déplacement : une règle de plus, les autres ne changent pas.
    expect(BUILTIN.f0209ebd3e2af439aa729027dfcfcd7678ed815651ac6c2f481316e7400e7510).toEqual([
      {},
      { texts: ['4ff410ed39c4', '9a61ad822349'], movement: { distance: { feet: 10 }, ask: true } },
      { texts: ['a20981be57f7'], ...hit('restrained') },
    ]);
  });

  it('accepte « à la touche ou à l’effleurement », « avec l’infusion », et rien d’autre que les moments connus', () => {
    const on = (value: string) => ({
      applies: [{ status: 'prone', target: 'targets', on: value }],
    });
    for (const known of ['graze', 'infuse']) {
      expect(() => checkRule(on(known), 'essai')).not.toThrow();
    }
    expect(() => checkRule(on('miss'), 'essai')).toThrow(
      'on must be use, hit, graze, infuse or enter',
    );
  });

  it('dit l’état posé à la touche ou à l’effleurement (#66)', () => {
    expect(BUILTIN.d3c35471e83f7b2aa32077c9eedde6a51cc653f3610e6dd360619d95f08f752e).toEqual({
      applies: [
        {
          status: 'surprised',
          target: 'targets',
          on: 'graze',
          duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
          turnOf: 'origin',
        },
      ],
    });
  });

  it('pose Braced à l’usage de Brace', () => {
    expect(new Catalog(BUILTIN).find('brace', '')).toEqual({
      applies: [{ status: 'braced', target: 'self', on: 'use' }],
      from: 'builtin',
    });
  });
});

describe('entrée déliée (#113)', () => {
  const infuses = { surge: 'prg', into: ['character' as const] };
  const body = { name: 'Infusion', target: 'targets' as const, on: 'infuse' as const };
  const hit = prone.applies![0]!;

  it('perd l’infusion et son corps, garde le reste', () => {
    const rule = { infuses, applies: [body, hit], cost: { type: 'act' as const, value: 1 } };
    expect(unlinked(rule)).toEqual({ applies: [hit], cost: { type: 'act', value: 1 } });
  });

  it('ne dit plus rien quand elle n’avait que l’infusion', () => {
    expect(unlinked({ infuses, applies: [body], from: 'builtin' })).toBeNull();
  });

  it('reste telle quelle sans infusion', () => {
    expect(unlinked(prone)).toBe(prone);
  });
});

describe('actions générales des surges (#120)', () => {
  const GENERAL = {
    adh: '0087c8b2ff240c7c861aa60f83eb81daad086190b9fceecd2272eb061e1592b5',
    chs: '4e1f11675e8da9741aee312a9d9d766c419563378d170147a33afaad3ce715a2',
    tsn: '3d34025b93d0dca03f260368811ca89606892242238c648a84077e7844b5a537',
  };
  const GRAVITATION = 'a6b661a266d63d6a28f2cc250b6b343ee485f6850adc93229829749ac2b67b4e';
  const things = (surge: string) => ({ infuses: { surge, into: ['item', 'location'] } });

  it.each(Object.entries(GENERAL))('%s infuse un objet ou un lieu, rien d’autre', (surge, id) => {
    expect(BUILTIN[id]).toEqual(things(surge));
  });

  it('Gravitation de même, sauf l’action de vol des adversaires, qui ne dit rien', () => {
    const rules = BUILTIN[GRAVITATION] as ActionRule[];
    expect(rules[0]).toEqual(things('grv'));
    expect(rules.slice(1)).toEqual([{ texts: [expect.stringMatching(/^[0-9a-f]{12}$/)] }]);
  });

  it('réglage des surges coupé : elles ne disent plus rien', () => {
    for (const id of Object.values(GENERAL)) {
      expect(unlinked(BUILTIN[id] as ActionRule)).toBeNull();
    }
  });
});
