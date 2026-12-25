import { describe, expect, it } from 'vitest';
import type { ExpiryEvent, StateStart } from '../src/api/types';
import { expiresOn } from '../src/states/expiry';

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
