import { describe, expect, it } from 'vitest';
import { filing, type Holding, settle, settleReinfuse } from '../src/rules/surge-actions';

const ACTIONS = [
  { id: 'fly', power: 'grv' },
  { id: 'lash', power: 'grv' },
  { id: 'stick', power: 'adh' },
];
const none = { add: [], remove: [], mark: [], unmark: [] };
const holding = (
  given: Partial<Record<keyof Holding, string[]>> = {},
  enabled = true,
): Holding => ({
  enabled,
  powers: new Set(given.powers ?? ['grv']),
  owned: new Set(given.owned),
  granted: new Set(given.granted),
  marked: new Set(given.marked),
});

describe('les actions qu’une surge donne', () => {
  it('sont ajoutées une fois, à qui a la surge', () => {
    expect(settle(ACTIONS, holding())).toEqual({
      ...none,
      add: ['fly', 'lash'],
      mark: ['fly', 'lash'],
    });
    const both = ['fly', 'lash'];
    expect(settle(ACTIONS, holding({ owned: both, granted: both, marked: both }))).toEqual(none);
    expect(settle(ACTIONS, holding({ powers: [] }))).toEqual(none);
  });

  it('ne doublent pas une action déjà là, et ne la retirent pas', () => {
    expect(settle(ACTIONS, holding({ owned: ['fly'] })).add).toEqual(['lash']);
    const mine = holding({ powers: [], owned: ['fly'], marked: ['fly'] });
    expect(settle(ACTIONS, mine)).toEqual({ ...none, unmark: ['fly'] });
  });

  it('ne reviennent pas quand on les a supprimées, même après avoir coupé le réglage', () => {
    const deleted = { owned: ['lash'], granted: ['lash'], marked: ['fly', 'lash'] };
    expect(settle(ACTIONS, holding(deleted))).toEqual(none);
    expect(settle(ACTIONS, holding(deleted, false))).toEqual({
      ...none,
      remove: ['lash'],
      unmark: ['lash'],
    });
    expect(settle(ACTIONS, holding({ marked: ['fly'] })).add).toEqual(['lash']);
  });

  it('partent avec la surge, et reviennent avec elle', () => {
    const lost = holding({
      powers: ['adh'],
      owned: ['lash', 'stick'],
      granted: ['lash', 'stick'],
      marked: ['fly', 'lash', 'stick'],
    });
    expect(settle(ACTIONS, lost)).toEqual({
      ...none,
      remove: ['lash'],
      unmark: ['fly', 'lash'],
    });
  });
});

describe('le rangement sous la surge', () => {
  const power = 'Actor.a.Item.p';
  const parent = (uuid: string, itemType = 'power') => ({ id: 'r', itemType, uuid });
  const ask = (given: Partial<Parameters<typeof filing>[0]> = {}) =>
    filing({ parents: [], power, owned: new Set([power]), filed: false, ...given });

  it('range l’action une fois, et laisse ensuite le choix du MJ', () => {
    expect(ask()).toEqual({ do: 'add' });
    expect(ask({ parents: [parent(power)], filed: true })).toEqual({ do: 'keep' });
    // Rangée par le système (surge reprise) ou à la main : on retient seulement que c'est fait.
    expect(ask({ parents: [parent(power)] })).toEqual({ do: 'mark' });
    // Le MJ a retiré la relation.
    expect(ask({ filed: true })).toEqual({ do: 'keep' });
    // Il l'a rangée ailleurs : une voie, ou un autre pouvoir du personnage.
    expect(ask({ parents: [parent('Actor.a.Item.x', 'path')] })).toEqual({ do: 'keep' });
    const other = 'Actor.a.Item.q';
    expect(ask({ parents: [parent(other)], owned: new Set([power, other]) })).toEqual({
      do: 'keep',
    });
  });

  it('refait la relation d’un personnage copié, qui vise encore l’original', () => {
    for (const filed of [true, false]) {
      expect(ask({ parents: [parent('Actor.b.Item.p')], filed })).toEqual({
        do: 'repoint',
        id: 'r',
      });
    }
    // Un jeton non lié hérite des relations de son personnage : les récrire les séparerait.
    expect(ask({ parents: [parent('Actor.b.Item.p')], token: true })).toEqual({ do: 'keep' });
  });
});

describe('« Réinfuser »', () => {
  const ask = (given: Partial<Parameters<typeof settleReinfuse>[0]> = {}) =>
    settleReinfuse({
      enabled: true,
      can: true,
      owned: false,
      removable: false,
      marked: false,
      gaining: true,
      ...given,
    });

  it('est donnée à qui gagne de quoi infuser, une fois', () => {
    expect(ask()).toBe('add');
    expect(ask({ owned: true })).toBe('mark');
    expect(ask({ marked: true, owned: true })).toBe(null);
    // Supprimée exprès.
    expect(ask({ marked: true })).toBe(null);
    // Au démarrage, rien ne dit qu'elle n'a pas été supprimée avant.
    expect(ask({ gaining: false })).toBe(null);
    expect(ask({ enabled: false })).toBe(null);
  });

  it('n’est retirée à qui n’a rien à infuser que si le socle peut la reprendre', () => {
    expect(ask({ can: false, owned: true, removable: true })).toBe('remove');
    expect(ask({ can: false, owned: true })).toBe(null);
    // Partie avec la surge, elle reviendra avec elle.
    expect(ask({ can: false, marked: true })).toBe('unmark');
    expect(ask({ can: false })).toBe(null);
  });
});
