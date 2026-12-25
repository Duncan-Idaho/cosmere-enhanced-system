import { describe, expect, it } from 'vitest';
import type { StateDuration } from '../src/api/types';
import { countInRounds, nthTurn, type Seat } from '../src/states/turn-count';

const seat = (id: string, started = false, fast = false): Seat => ({ id, started, fast });

describe('le N-ième tour à venir d’un personnage', () => {
  it('à 0 : le tour en cours s’il est à lui, sinon son prochain', () => {
    expect(nthTurn({ seats: [seat('a', true)], running: 'a' }, 0)).toEqual({
      combatant: 'a',
      rounds: 0,
    });
    expect(nthTurn({ seats: [seat('a', true)], running: 'b' }, 0)?.rounds).toBe(1);
  });

  it('compte ce round s’il n’a pas joué, le suivant s’il joue ou a joué', () => {
    const count = (started: boolean, running: string | null, n = 1) =>
      nthTurn({ seats: [seat('a', started)], running }, n)?.rounds;
    expect(count(false, 'b')).toBe(0);
    expect(count(false, null)).toBe(0);
    expect(count(true, 'b')).toBe(1);
    expect(count(false, 'a')).toBe(1);
    expect(count(false, 'b', 3)).toBe(2);
    expect(count(true, 'b', 3)).toBe(3);
  });

  it('boss : le tour rapide puis le lent, chacun compte', () => {
    const boss = (fast: boolean, slow: boolean, running: string | null, n = 1) =>
      nthTurn({ seats: [seat('lent', slow), seat('rapide', fast, true)], running }, n);
    expect(boss(false, false, null)).toEqual({ combatant: 'rapide', rounds: 0 });
    expect(boss(true, false, 'rapide')).toEqual({ combatant: 'lent', rounds: 0 });
    expect(boss(true, true, 'lent')).toEqual({ combatant: 'rapide', rounds: 1 });
    expect(boss(true, true, 'lent', 2)).toEqual({ combatant: 'lent', rounds: 1 });
    expect(boss(true, false, null, 4)).toEqual({ combatant: 'rapide', rounds: 2 });
  });

  it('personne à compter : rien', () => {
    expect(nthTurn({ seats: [], running: 'a' }, 1)).toBeNull();
  });
});

describe('une durée en tours rangée en rounds', () => {
  const seating = { seats: [seat('a', true)], running: 'a' };
  const duration = (given: Partial<StateDuration>): StateDuration => ({
    value: 1,
    units: 'turns',
    expiry: 'turnEnd',
    ...given,
  });

  it('dit le combattant et les rounds à attendre', () => {
    expect(countInRounds(duration({}), { combatant: null }, seating)).toEqual({
      duration: { value: 1, units: 'rounds', expiry: 'turnEnd' },
      start: { combatant: 'a' },
    });
    // Le début du tour en cours est passé.
    const start = countInRounds(
      duration({ value: 0, expiry: 'turnStart' }),
      { combatant: 'a' },
      seating,
    );
    expect(start.duration.value).toBe(1);
  });

  it('laisse les autres durées telles quelles', () => {
    for (const given of [
      { value: null },
      { units: 'rounds' as const },
      { expiry: null },
      { expiry: 'roundEnd' as const },
    ]) {
      const whole = duration(given);
      expect(countInRounds(whole, { combatant: 'a' }, seating).duration).toBe(whole);
    }
  });
});
