import { describe, expect, it } from 'vitest';
import { checkRule } from '../src/catalog/validate';
import { BUILTIN } from '../src/catalog/builtin';
import { countWithin, figureSide, isSpot, proposedName, sturdiness } from '../src/infusions/tokens';
import type { ActionRule } from '../src/api/types';

describe('la santé et les défenses d’un jeton créé', () => {
  it('viennent de la surge : 5 par rang, et 10 plus le modificateur', () => {
    expect(sturdiness({ rank: 3, mod: 6 })).toEqual({ health: 15, defense: 16 });
  });
  it('sont nulles pour une illusion de lumière', () => {
    expect(sturdiness(null)).toEqual({ health: 0, defense: 0 });
  });
  it('sans rang, il ne se brise pas en naissant', () => {
    expect(sturdiness({ rank: 0, mod: 0 }).health).toBe(5);
  });
});

it('la taille proposée est celle du modèle, au plus celle de la surge', () => {
  expect(figureSide(10, 20)).toBe(10);
  expect(figureSide(15, 5)).toBe(5);
  expect(figureSide(null, 2.5)).toBe(2.5);
  expect(figureSide(null, 10)).toBe(5);
});

it('le nombre de jetons reste entre 1 et ce que permet le talent', () => {
  expect([0, 2, 9, NaN, 2.7].map((value) => countWithin(value, 4))).toEqual([1, 2, 4, 1, 2]);
});

describe('le format', () => {
  const spot = { scene: 's', x: 0, y: 100, size: 5, name: 'Garde', img: 'a.png' };
  it('lit où créer un jeton', () => {
    expect(isSpot(spot)).toBe(true);
    for (const wrong of [{ size: 0 }, { x: '1' }, { name: ' ' }, { img: undefined }]) {
      expect(isSpot({ ...spot, ...wrong })).toBe(false);
    }
  });
  const rule = (given: object) => ({ infuses: { surge: 'ill', into: ['character'], ...given } });
  it('valide l’action', () => {
    expect(() => checkRule(rule({ token: {} }), 'x')).not.toThrow();
    expect(() => checkRule(rule({ token: { img: 'a.png', solid: 'trs' } }), 'x')).not.toThrow();
    expect(() => checkRule(rule({ token: { solid: 3 } }), 'x')).toThrow(/token/);
    expect(() => checkRule(rule({ token: {}, into: ['location'] }), 'x')).toThrow(/character/);
    const both = { token: {}, tile: {}, into: ['character'] };
    expect(() => checkRule(rule(both), 'x')).toThrow(/infuses/);
  });
});

it('la liste intégrée crée un jeton pour les trois actions du livre', () => {
  const made = Object.values(BUILTIN)
    .flat()
    .map((rule) => (rule as ActionRule).infuses)
    .filter((infuses) => infuses?.token);
  expect(made).toHaveLength(3);
  const found = made.map((infuses) => [infuses!.surge, infuses!.token!.solid, !!infuses!.more]);
  expect(found).toEqual(
    expect.arrayContaining([
      ['ill', undefined, true],
      ['ill', 'trs', true],
      ['tsn', 'tsn', false],
    ]),
  );
});

it('le nom proposé suit l’image posée : le fichier choisi passe avant la liste', () => {
  expect(proposedName('', 'Caisse')).toBe('Caisse');
  expect(proposedName('a/Vieux_tonneau.webp?1', 'Caisse')).toBe('Vieux tonneau');
  expect(proposedName('a/.png', 'Caisse')).toBe('Caisse');
});
