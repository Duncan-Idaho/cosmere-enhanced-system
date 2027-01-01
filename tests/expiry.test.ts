import { describe, expect, it } from 'vitest';
import type { ExpiryEvent, StateDuration, StateStart } from '../src/api/types';
import {
  countedDuration,
  endsByItself,
  expiresOn,
  inLastRound,
  overdue,
  reachedAt,
  turnPhase,
} from '../src/states/expiry';

const start = (given: Partial<StateStart> = {}): StateStart => ({
  combat: null,
  combatant: null,
  round: null,
  turn: null,
  time: null,
  ...given,
});

const effect = (expiry: ExpiryEvent | null, given: Partial<StateStart> = {}, reached = true) => ({
  duration: { value: null, units: 'seconds' as const, expiry },
  start: start(given),
  reached,
});

describe('fin d’un effet sur un événement', () => {
  it('demande l’événement nommé par la durée, et une durée atteinte', () => {
    const rest = 'cosmere-enhanced-system.rest';
    expect(expiresOn(effect(rest), rest, {})).toBe(true);
    expect(expiresOn(effect(rest), 'cosmere-enhanced-system.longRest', {})).toBe(false);
    expect(expiresOn(effect(null), rest, {})).toBe(false);
    expect(expiresOn(effect(rest, {}, false), rest, {})).toBe(false);
    expect(expiresOn(effect('combatEnd'), 'combatEnd', { combat: 'c' })).toBe(true);
  });

  it('compte le tour du combattant dit à la pose, dans la même rencontre', () => {
    const posed = effect('turnEnd', { combat: 'c', combatant: 'origine' });
    const moment = { combat: 'c', bearer: ['porteur'] };
    expect(expiresOn(posed, 'turnEnd', { ...moment, combatant: 'origine' })).toBe(true);
    expect(expiresOn(posed, 'turnEnd', { ...moment, combatant: 'porteur' })).toBe(false);
    expect(expiresOn(posed, 'turnEnd', moment)).toBe(false);
  });

  it('compte sinon le tour du porteur, quel que soit son combattant', () => {
    const moment = { combat: 'c', bearer: ['rapide', 'lent'] };
    for (const posed of [
      effect('turnStart'),
      effect('turnStart', { combat: 'x', combatant: 'y' }),
    ]) {
      expect(expiresOn(posed, 'turnStart', { ...moment, combatant: 'lent' })).toBe(true);
      expect(expiresOn(posed, 'turnStart', { ...moment, combatant: 'autre' })).toBe(false);
    }
  });
});

describe('fin d’une rencontre', () => {
  const moment = { combat: 'c' };

  it('finit un effet sans état compté en tours dans cette rencontre, et lui seul', () => {
    const penalty = { ...effect('turnStart', { combat: 'c' }), statusless: true };
    expect(expiresOn(penalty, 'combatEnd', moment)).toBe(true);
    expect(expiresOn(penalty, 'combatEnd', { combat: 'autre' })).toBe(false);
    expect(expiresOn({ ...penalty, statusless: false }, 'combatEnd', moment)).toBe(false);
  });
});

describe('durée comptée', () => {
  const rounds = (value: number | null, expiry: ExpiryEvent | null = 'turnEnd'): StateDuration => ({
    value,
    units: 'rounds',
    expiry,
  });
  const posed = start({ combat: 'c', combatant: 'a', round: 3 });

  it('compte les rounds jusqu’à celui de l’événement', () => {
    const at = (value: number | null, round: number) =>
      reachedAt(rounds(value), posed, { combat: 'c', round }, false);
    expect(at(0, 3)).toBe(true);
    expect(at(1, 3)).toBe(false);
    expect(at(1, 4)).toBe(true);
    expect(at(null, 3)).toBe(true);
  });

  it('posée avant la rencontre : compte depuis que le porteur y est entré', () => {
    const turns = { ...rounds(1), units: 'turns' as const };
    const before = start({ time: 10 });
    expect(reachedAt(turns, before, { combat: 'c', round: 2, joined: 2 }, false)).toBe(true);
    expect(
      reachedAt({ ...turns, value: 2 }, before, { combat: 'c', round: 2, joined: 2 }, false),
    ).toBe(false);
  });

  it('laisse à Foundry le temps du monde', () => {
    const minutes = { value: 1, units: 'minutes' as const, expiry: null };
    for (const native of [true, false]) {
      expect(reachedAt(minutes, posed, { combat: 'c', round: 3 }, native)).toBe(native);
    }
  });

  it('finit au round suivant si le combattant attendu ne joue pas', () => {
    const late = (value: number | null, round: number, event: ExpiryEvent = 'roundEnd') =>
      overdue({ duration: rounds(value), start: posed }, event, { combat: 'c', round });
    expect(late(null, 3)).toBe(false);
    expect(late(0, 3)).toBe(false);
    expect(late(0, 4)).toBe(true);
    expect(late(1, 4)).toBe(true);
    expect(late(2, 4)).toBe(false);
    expect(late(1, 4, 'turnEnd')).toBe(false);
    expect(
      overdue({ duration: rounds(0), start: posed }, 'roundEnd', { combat: 'x', round: 9 }),
    ).toBe(false);
  });

  it('finit avec sa rencontre ce qui se compte en tours ou en rounds, et cela seulement', () => {
    const ended = (duration: StateDuration, combat = 'c') =>
      overdue({ duration, start: posed }, 'combatEnd', { combat, round: 3 });
    expect(ended(rounds(1))).toBe(true);
    expect(ended(rounds(null, 'turnStart'))).toBe(true);
    expect(ended(rounds(2, null))).toBe(true);
    expect(ended(rounds(1), 'x')).toBe(false);
    expect(ended({ value: null, units: 'seconds', expiry: null })).toBe(false);
    expect(ended({ value: null, units: 'seconds', expiry: 'cosmere-enhanced-system.rest' })).toBe(
      false,
    );
  });
});

describe('« N rounds » : la même phase du round dit (#24)', () => {
  const [fastPC, fastNPC, slowPC, slowNPC] = [
    turnPhase(true, 'fast'),
    turnPhase(false, 'fast'),
    turnPhase(true, 'slow'),
    turnPhase(false, 'slow'),
  ] as const;
  const posed = (value: number, phase: number | null) => ({
    duration: { value, units: 'rounds' as const, expiry: null },
    start: start({ combat: 'c', combatant: 'a', round: 1 }),
    reached: true,
    phase,
  });
  const ends = (
    effect: ReturnType<typeof posed>,
    event: ExpiryEvent,
    round: number,
    phase: number | null = null,
  ) => expiresOn(effect, event, { combat: 'c', combatant: 'b', round, phase });

  it('range les phases ; une vitesse inconnue compte comme lente', () => {
    expect([fastPC, fastNPC, slowPC, slowNPC]).toEqual([0, 1, 2, 3]);
    expect(turnPhase(false, null)).toBe(slowNPC);
  });

  it('finit au premier tour de cette phase, pas avant', () => {
    const effect = posed(1, slowPC);
    expect(ends(effect, 'turnStart', 1, slowNPC)).toBe(false);
    expect(ends(effect, 'roundEnd', 1)).toBe(false);
    expect(ends(effect, 'roundStart', 2)).toBe(false);
    expect(ends(effect, 'turnStart', 2, fastNPC)).toBe(false);
    expect(ends(effect, 'turnEnd', 2)).toBe(false);
    expect(ends(effect, 'turnStart', 2, slowPC)).toBe(true);
    expect(ends(posed(2, slowPC), 'turnStart', 2, slowPC)).toBe(false);
  });

  it('phase vide : au premier tour d’une phase plus tardive, sinon avec le round', () => {
    expect(ends(posed(1, fastNPC), 'turnStart', 2, slowNPC)).toBe(true);
    expect(ends(posed(1, slowNPC), 'roundEnd', 2)).toBe(true);
    expect(ends(posed(1, slowNPC), 'roundStart', 3)).toBe(true);
  });

  it('sans phase connue, au début du round ; dans sa rencontre seulement', () => {
    expect(ends(posed(1, null), 'roundStart', 2)).toBe(true);
    expect(expiresOn(posed(1, null), 'roundStart', { combat: 'x', round: 2 })).toBe(false);
  });
});

describe('un effet qui finit par sa propre durée (#73)', () => {
  const posed = { combat: 'c', combatant: 'origine', round: 1 };
  const counted = {
    duration: { value: 1, units: 'rounds' as const, expiry: 'turnEnd' as const },
    start: start(posed),
  };
  const uncounted = effect('turnStart', posed);
  const at = (round: number) => ({ combat: 'c', round });

  it('n’en a pas sans compte ni événement', () => {
    for (const counts of [true, false]) {
      expect(endsByItself(effect(null, posed), counts, at(1))).toBe(false);
    }
  });

  it('en Foundry 14, suit toute durée', () => {
    expect(endsByItself(counted, true, at(1))).toBe(true);
    expect(endsByItself(uncounted, true, at(5))).toBe(true);
  });

  it('en Foundry 13, suit une durée comptée jusqu’à une étape de rencontre, et elle seule', () => {
    expect(endsByItself(counted, false, at(1))).toBe(true);
    const other = (given: Partial<StateDuration>) => ({
      ...counted,
      duration: { ...counted.duration, ...given },
    });
    expect(endsByItself(other({ units: 'turns' }), false, at(1))).toBe(true);
    expect(endsByItself(other({ units: 'minutes', expiry: null }), false, at(1))).toBe(false);
    expect(endsByItself(other({ expiry: null }), false, at(1))).toBe(true);
    expect(endsByItself(other({ expiry: null }), false, { combat: 'x', round: 1 })).toBe(false);
  });

  it('en Foundry 13, attend le tour dit, au plus jusqu’au round suivant', () => {
    expect(endsByItself(uncounted, false, at(1))).toBe(true);
    expect(endsByItself(uncounted, false, at(2))).toBe(true);
    expect(endsByItself(uncounted, false, at(3))).toBe(false);
  });

  it('en Foundry 13, laisse les fins qui ne dépendent pas de cette rencontre', () => {
    expect(endsByItself(effect('cosmere-enhanced-system.rest', posed), false, at(9))).toBe(true);
    expect(endsByItself(effect('turnEnd'), false, at(9))).toBe(true);
  });
});

describe('« N rounds » qui se maintiennent : la fin attend le tour du porteur (#55)', () => {
  const slow = turnPhase(true, 'slow');
  const fast = turnPhase(true, 'fast');
  const ends = (
    event: ExpiryEvent,
    round: number,
    given: { combatant?: string; phase?: number; awaited?: boolean } = {},
    from: number | null = slow,
  ) =>
    expiresOn(
      {
        duration: { value: 1, units: 'rounds', expiry: null },
        start: start({ combat: 'c', combatant: 'a', round: 1 }),
        reached: true,
        phase: from,
        maintained: true,
      },
      event,
      { combat: 'c', round, bearer: ['a'], combatant: 'b', ...given },
    );

  it('attend tant que le porteur a un tour à jouer, et finit avec lui', () => {
    expect(ends('turnStart', 2, { phase: slow, awaited: true })).toBe(false);
    expect(ends('turnStart', 2, { combatant: 'a', phase: slow, awaited: true })).toBe(false);
    expect(ends('turnEnd', 2, { phase: slow })).toBe(false);
    expect(ends('turnEnd', 1, { combatant: 'a', phase: slow })).toBe(false);
    expect(ends('turnEnd', 2, { combatant: 'a', phase: slow })).toBe(true);
  });

  it('posé entre deux tours, passe le début du round', () => {
    expect(ends('roundStart', 2, { awaited: true }, null)).toBe(false);
    expect(ends('roundStart', 2, { awaited: false }, null)).toBe(true);
    expect(ends('turnEnd', 2, { combatant: 'a', phase: fast }, null)).toBe(true);
  });

  it('un tour joué plus tôt que la phase de la pose ne le finit pas : la règle reprend', () => {
    expect(ends('turnEnd', 2, { combatant: 'a', phase: fast })).toBe(false);
    expect(ends('turnStart', 2, { phase: slow, awaited: false })).toBe(true);
  });

  it('sans tour du porteur, finit avec le round, jamais plus tard', () => {
    expect(ends('roundEnd', 2, { awaited: true })).toBe(true);
    expect(ends('roundStart', 3, { awaited: true })).toBe(true);
  });

  it('connaît son dernier round', () => {
    const last = (round: number, combat = 'c') =>
      inLastRound(
        { value: 2, units: 'rounds', expiry: null },
        start({ combat: 'c', round: 1 }),
        combat,
        round,
      );
    expect([last(2), last(3), last(4), last(3, 'x')]).toEqual([false, true, true, false]);
  });
});

describe('une durée tirée des rangs', () => {
  const ranks = (skill: string) => (skill === 'fer' ? 3 : 0);

  it('devient un nombre, au moins 1 ; les autres ne changent pas', () => {
    const rounds = { units: 'rounds' as const };
    expect(countedDuration({ ...rounds, value: { ranks: 'fer' } }, ranks)).toEqual({
      ...rounds,
      value: 3,
    });
    expect(countedDuration({ value: { ranks: 'ath' } }, ranks)).toEqual({ value: 1 });
    expect(countedDuration({ value: 2 }, ranks)).toEqual({ value: 2 });
    expect(countedDuration({ value: null, expiry: 'turnEnd' }, ranks)).toEqual({
      value: null,
      expiry: 'turnEnd',
    });
    expect(countedDuration({ expiry: 'turnEnd' }, ranks)).toEqual({ expiry: 'turnEnd' });
  });
});
