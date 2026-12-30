import { describe, expect, it } from 'vitest';
import type { InfusionData } from '../src/api/types';
import { checkRule } from '../src/catalog/validate';
import {
  credited,
  following,
  infusionName,
  neededRanks,
  rangeOf,
  readInfusionData,
  renamed,
  resolveAmount,
  room,
} from '../src/infusions/data';
import { aim, paidInvestiture, placement } from '../src/infusions/placement';
import { infusionReach, reinfuseCost } from '../src/infusions/terms';
import { countRound, placedAt, roundsPerPoint, verdictOf } from '../src/infusions/upkeep';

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

  it('la reprise se limite à la place qui reste, et la portée se dit même sans distance', () => {
    expect([room(4, 5), room(5, 5), room(7, 5), room(2, null)]).toEqual([1, 0, 0, Infinity]);
    expect([rangeOf(5, 5), rangeOf(10, 5), rangeOf(null, 5)]).toEqual(['in', 'out', 'unknown']);
  });

  it('5 pieds et une action pour réinfuser ; une illusion est gratuite, à la portée du lien de spren', () => {
    expect([infusionReach('grv'), reinfuseCost('grv')]).toEqual([5, { type: 'act', value: 1 }]);
    expect([infusionReach('ill'), reinfuseCost('ill').type]).toEqual([30, 'fre']);
    expect(infusionReach('ill', [], false)).toBe(5);
  });

  it('le talent qui porte le plus loin l’emporte, pour ses surges', () => {
    const distant = { feet: 20 };
    const bond = { bond: 100 };
    expect(infusionReach('grv', [distant, bond])).toBe(20);
    expect(infusionReach('ill', [distant])).toBe(30);
    expect(infusionReach('ill', [distant, bond])).toBe(100);
    expect(infusionReach('ill', [distant, bond], false)).toBe(20);
    expect(infusionReach('grv', [{ feet: 3 }])).toBe(5);
    const spark = { feet: 20, surges: ['dvs'] };
    expect([infusionReach('grv', [spark]), infusionReach('dvs', [spark])]).toEqual([5, 20]);
  });

  it('le nom dit les points, tant que personne ne l’a changé', () => {
    expect(infusionName('Entrave', 3)).toBe('Entrave [3]');
    expect(infusionName('Entrave', null)).toBe('Entrave');
    expect(renamed('Entrave [3]', 3, 2)).toBe('Entrave [2]');
    expect(renamed('Ma botte', 3, 2)).toBe('Ma botte');
    expect(renamed('Entrave [4]', 3, 2)).toBe('Entrave [4]');
  });

  it('le nom d’une cible en plus suit les points de l’origine, même après en avoir manqué', () => {
    expect(following('Entrave [4]', 2)).toBe('Entrave [2]');
    expect(following('Ma botte', 2)).toBe('Ma botte');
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

  it('peut dire que l’action reprend des infusions', () => {
    expect(() => checkRule({ recovers: true }, 'essai')).not.toThrow();
    expect(() => checkRule({ recovers: 1 }, 'essai')).toThrow('recovers');
  });

  it('un talent peut dire d’où l’on touche ses infusions', () => {
    const reach = (infusionReach: unknown) => () => checkRule({ infusionReach }, 'essai');
    expect(reach({ feet: 20 })).not.toThrow();
    expect(reach({ bond: 100, surges: ['ill'] })).not.toThrow();
    for (const bad of [
      20,
      {},
      { feet: '20' },
      { feet: 20, bond: 30 },
      { feet: 20, surges: 'grv' },
    ]) {
      expect(reach(bad)).toThrow('infusionReach');
    }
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

describe('la dépense', () => {
  const ranks = (skill: string) => (skill === 'grv' ? 3 : 0);

  it('un point tous les N rounds ; une minute en compte 6 ; des rangs nuls en comptent 1', () => {
    expect(roundsPerPoint({}, ranks)).toBe(1);
    expect(roundsPerPoint({ every: { ranks: 'grv' } }, ranks)).toBe(3);
    expect(roundsPerPoint({ every: { ranks: 'adh' } }, ranks)).toBe(1);
    expect(roundsPerPoint({ every: 10, units: 'minutes' }, ranks)).toBe(60);
  });

  it('est gratuite selon l’auteur, qui en meurt ce qu’il maintenait', () => {
    const alive = { investiture: 1, dead: false, holds: true };
    const dead = { ...alive, dead: true };
    const empty = { ...alive, investiture: 0 };
    expect(verdictOf({}, alive)).toBe('spend');
    expect(verdictOf({ free: 'always' }, alive)).toBe('free');
    expect(verdictOf({ free: 'always' }, empty)).toBe('spend');
    expect(verdictOf({ free: 'always' }, dead)).toBe('end');
    expect(verdictOf({ free: 'held' }, alive)).toBe('free');
    expect(verdictOf({ free: 'held' }, { ...alive, holds: false })).toBe('spend');
    expect(verdictOf({ free: 'held' }, { ...dead, holds: false })).toBe('spend');
    expect(verdictOf({ free: 'ask' }, alive)).toBe('ask');
    expect(verdictOf({ free: 'ask' }, empty)).toBe('spend');
    expect(verdictOf({ free: 'ask' }, dead)).toBe('spend');
    expect(verdictOf({}, dead)).toBe('spend');
  });

  /** Joue les rounds donnés et rend ceux où un point part. */
  function falls(every: number, rounds: number[], single: boolean, write = single) {
    let state: Pick<InfusionData, 'last' | 'progress'> = {
      last: { combat: 'c', round: 1, time: 0 },
      progress: 0,
    };
    return rounds.filter((round) => {
      const counted = countRound(state, { combat: 'c', round, every, single });
      if (!counted) return false;
      if (write || counted.falls) {
        state = { progress: counted.progress, last: { combat: 'c', round, time: 0 } };
      }
      return counted.falls;
    });
  }

  it('suit la cadence, en auto comme en manuel où rien ne s’écrit entre deux points', () => {
    const rounds = [2, 3, 4, 5, 6, 7];
    for (const single of [true, false]) {
      expect(falls(1, rounds, single)).toEqual(rounds);
      expect(falls(3, rounds, single)).toEqual([4, 7]);
    }
  });

  it('ne compte jamais deux fois un round, même après un retour en arrière', () => {
    expect(falls(1, [2, 2, 3, 2, 3, 4], true)).toEqual([2, 3, 4]);
    expect(falls(1, [1], true)).toEqual([]);
  });

  it('repart à la rencontre suivante, sans perdre l’avancement', () => {
    const state = { last: { combat: 'avant', round: 9, time: 0 }, progress: 1 };
    const tick = { combat: 'c', round: 1, every: 2, single: true };
    expect(countRound(state, tick)).toEqual({ falls: true, progress: 0 });
    expect(countRound({ last: null, progress: 0 }, tick)).toEqual({ falls: false, progress: 1 });
  });

  it('le tour où l’on infuse ne compte pas, le suivant oui', () => {
    expect(placedAt(2, true)).toBe(2);
    expect(placedAt(2, false)).toBe(1);
    expect(placedAt(2, null)).toBe(2);
  });
});
