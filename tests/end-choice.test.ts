import { describe, expect, it } from 'vitest';
import { asksEnd, endOptions, ENDS, endsFor } from '../src/sheet/end-choice';
import { validDuration } from '../src/states/expiry';
import en from '../lang/en.json';

describe('la fin choisie à la pose', () => {
  it('ne propose les tours que pendant une rencontre, et le tour en cours que s’il y en a un', () => {
    const ids = (combat: boolean, running: string | null) =>
      endsFor(combat, running).map(({ id }) => id);
    expect(ids(false, null)).toEqual(['none', 'scene', 'rest', 'longRest']);
    expect(ids(true, null)).not.toContain('thisTurn');
    expect(ids(true, 'a')).toEqual(ENDS.map(({ id }) => id));
  });

  it('rend une durée de l’API, comptée sur le bon combattant', () => {
    expect(endOptions({ end: 'none', turnOf: 'b' }, 'a')).toEqual({});
    expect(endOptions({}, 'a')).toEqual({});
    expect(endOptions({ end: 'thisTurn', turnOf: 'b' }, 'a')).toEqual({
      duration: { value: 0, units: 'turns', expiry: 'turnEnd' },
      start: { combatant: 'a' },
    });
    expect(endOptions({ end: 'nextTurnEnd', turnOf: 'b' }, 'a')).toEqual({
      duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      start: { combatant: 'b' },
    });
    expect(endOptions({ end: 'combat', turnOf: 'b' }, 'a')).toEqual({
      duration: { value: null, units: 'seconds', expiry: 'combatEnd' },
    });
  });

  it('chaque fin est valide et a son texte', () => {
    for (const { id, duration } of ENDS) {
      expect(en.CES.Sheet.End).toHaveProperty(id);
      if (duration) expect(validDuration(duration)).toBe(true);
    }
  });

  it('ne demande rien pour un état qui a sa propre fin', () => {
    expect(asksEnd('slowed')).toBe(true);
    expect(asksEnd('prone')).toBe(false);
    expect(asksEnd('unconscious')).toBe(false);
  });
});
