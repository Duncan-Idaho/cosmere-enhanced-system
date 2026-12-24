import { describe, expect, it } from 'vitest';
import type { StateInstance } from '../src/api/types';
import { injuryState } from '../src/rules/injury';
import { canFall, crossing, endsEmpowered, restedExhausted } from '../src/rules/recovery';

const instance = (effect: string, level: number, removable = true) =>
  ({ effect, level, removable }) as StateInstance;

describe('repos', () => {
  it('finit Empowered à tout repos, ou au repos long seulement', () => {
    expect(endsEmpowered('short', 'rest')).toBe(true);
    expect(endsEmpowered('long', 'rest')).toBe(true);
    expect(endsEmpowered('short', 'long')).toBe(false);
    expect(endsEmpowered('long', 'long')).toBe(true);
  });

  it('baisse le plus haut Exhausted du personnage, jamais celui d’un objet', () => {
    const list = [instance('a', 1), instance('b', 3), instance('c', 5, false), instance('d', 3)];
    expect(restedExhausted(list)?.effect).toBe('b');
    expect(restedExhausted([instance('c', 5, false)])).toBeNull();
    expect(restedExhausted([])).toBeNull();
  });
});

describe('santé à 0', () => {
  it('voit la chute et le retour, pas un changement du même côté', () => {
    expect(crossing(5, 0)).toBe('fall');
    expect(crossing(0, 1)).toBe('recover');
    expect(crossing(5, 1)).toBeNull();
    expect(crossing(0, 0)).toBeNull();
  });

  it('ne concerne que les personnages et les adversaires', () => {
    expect(['character', 'adversary', 'vehicle'].map(canFall)).toEqual([true, true, false]);
  });
});

describe('état d’une blessure', () => {
  it('suit le dé de la table d’effets du système', () => {
    const states = [1, 2, 3, 4, 5, 6, 7, 8].map((roll) => {
      const found = injuryState('flesh_wound', roll);
      return found && `${found.status} ${found.levels}`;
    });
    expect(states).toEqual([
      'exhausted 1',
      'exhausted 1',
      'exhausted 2',
      'slowed 1',
      'slowed 1',
      'disoriented 1',
      'surprised 1',
      null,
    ]);
  });

  it('est Dead pour une blessure mortelle, sans jet', () => {
    expect(injuryState('death', null)).toEqual({ status: 'dead', levels: 1 });
    expect(injuryState('permanent_injury', null)).toBeNull();
  });
});
