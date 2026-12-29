import { describe, expect, it } from 'vitest';
import type { InfusionData } from '../src/api/types';
import { checkRule } from '../src/catalog/validate';
import {
  credited,
  infusionName,
  neededRanks,
  readInfusionData,
  renamed,
  resolveAmount,
} from '../src/infusions/data';
import { aim, paidInvestiture, placement } from '../src/infusions/placement';

const data: InfusionData = {
  id: 'abc',
  author: 'Actor.a',
  surge: 'grv',
  target: 'character',
  points: 3,
  upkeep: { every: { ranks: 'adh' } },
  progress: 0,
  last: null,
};

describe('les données d’une infusion', () => {
  it('se lisent, et rien d’illisible ne passe', () => {
    expect(readInfusionData(data)).toEqual(data);
    expect(readInfusionData({ ...data, points: null })).toMatchObject({ points: null });
    for (const bad of [
      undefined,
      { ...data, id: '' },
      { ...data, author: undefined },
      { ...data, surge: 3 },
      { ...data, target: 'door' },
      { ...data, points: 0 },
      { ...data, points: 1.5 },
      { ...data, points: '3' },
      { ...data, upkeep: { every: 0 } },
      { ...data, upkeep: { units: 'hours' } },
      { ...data, upkeep: { free: 'yes' } },
    ]) {
      expect(readInfusionData(bad)).toBeNull();
    }
  });

  it('lisent les rangs au moment voulu, et gardent ceux qu’il faut d’un auteur qui part', () => {
    expect(resolveAmount(2, () => 9)).toBe(2);
    expect(resolveAmount({ ranks: 'grv' }, (skill) => (skill === 'grv' ? 4 : 0))).toBe(4);
    expect(neededRanks(data)).toEqual(['grv', 'adh']);
    expect(neededRanks({ ...data, upkeep: { every: { ranks: 'grv' } } })).toEqual(['grv']);
    expect(neededRanks({ ...data, upkeep: {} })).toEqual(['grv']);
  });

  it('l’investiture rendue ne dépasse pas le maximum, et ne baisse jamais', () => {
    expect(credited(2, 5, 2)).toBe(4);
    expect(credited(4, 5, 3)).toBe(5);
    expect(credited(7, 5, 1)).toBe(7);
    expect(credited(2, null, 9)).toBe(11);
  });

  it('le nom dit les points, tant que personne ne l’a changé', () => {
    expect(infusionName('Entrave', 3)).toBe('Entrave [3]');
    expect(infusionName('Entrave', null)).toBe('Entrave');
    expect(renamed('Entrave [3]', 3, 2)).toBe('Entrave [2]');
    expect(renamed('Ma botte', 3, 2)).toBe('Ma botte');
    expect(renamed('Entrave [4]', 3, 2)).toBe('Entrave [4]');
  });
});

describe('la pose à l’usage', () => {
  it('va au premier personnage visé, les autres en plus', () => {
    expect(aim(['character'], ['Actor.b', 'Actor.c', 'Actor.b'], 'Actor.a')).toEqual({
      into: 'Actor.b',
      more: ['Actor.c'],
    });
    expect(aim(['self', 'character'], ['Actor.b'], 'Actor.a').into).toBe('Actor.b');
  });

  it('va sur soi sans autre cible, ou quand on se vise', () => {
    expect(aim(['self', 'character'], [], 'Actor.a').into).toBe('self');
    expect(aim(['self', 'item'], ['Actor.a'], 'Actor.a').into).toBe('self');
  });

  it('laisse la cible à dire : objet, lieu, ou personne de visé', () => {
    expect(aim(['character'], [], 'Actor.a')).toEqual({ more: [] });
    expect(aim(['character'], ['Actor.a'], 'Actor.a')).toEqual({ more: [] });
    expect(aim(['item'], ['Actor.b'], 'Actor.a')).toEqual({ more: [] });
    expect(aim(['self', 'item'], [], 'Actor.a')).toEqual({ more: [] });
  });

  it('attend un accord : test à juger, cible à dire, ou personnage d’un autre en manuel', () => {
    for (const mode of ['manual', 'auto'] as const) {
      expect(placement({ mode, test: true, owned: true })).toBe('due');
      expect(placement({ mode, test: false, owned: null })).toBe('due');
      expect(placement({ mode, test: false, owned: true })).toBe('play');
    }
    expect(placement({ mode: 'manual', test: false, owned: false })).toBe('due');
    expect(placement({ mode: 'auto', test: false, owned: false })).toBe('play');
  });

  it('infuse l’investiture validée dans la fenêtre de dépense, et elle seule', () => {
    expect(
      paidInvestiture([
        { type: 'resource', resource: 'inv', value: { actual: 2 } },
        { type: 'resource', resource: 'foc', value: { actual: 4 } },
        { type: 'itemResource', resource: 'inv', value: { actual: 4 } },
      ]),
    ).toBe(2);
    expect(paidInvestiture(undefined)).toBe(0);
    expect(paidInvestiture(null)).toBe(0);
  });
});

describe('l’infusion d’une action, dans le catalogue', () => {
  const check = (infuses: unknown) => () => checkRule({ infuses }, 'essai');

  it('est acceptée bien écrite', () => {
    expect(
      check({ surge: 'grv', into: ['self', 'character'], upkeep: { free: 'held' }, more: 2 }),
    ).not.toThrow();
    expect(check({ surge: 'grv', into: ['item'], more: { ranks: 'grv' } })).not.toThrow();
  });

  it('dit ce qui est faux', () => {
    expect(check('grv')).toThrow('infuses must be');
    expect(check({ into: ['self'] })).toThrow('surge');
    expect(check({ surge: 'grv', into: [] })).toThrow('into');
    expect(check({ surge: 'grv', into: ['door'] })).toThrow('into');
    expect(check({ surge: 'grv', into: ['self'], upkeep: { units: 'days' } })).toThrow('upkeep');
    expect(check({ surge: 'grv', into: ['self'], more: 0 })).toThrow('more');
  });
});
