import { describe, expect, it } from 'vitest';
import { type Holding, settle } from '../src/rules/surge-actions';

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
