import { describe, expect, it } from 'vitest';
import { type Box, mentionsRange, squares, writtenReach } from '../src/positions/geometry';

const at = (x: number, y: number, over: Partial<Box> = {}): Box => ({
  x,
  y,
  z: 0,
  width: 1,
  height: 1,
  ...over,
});

describe('distance entre jetons, en cases', () => {
  it('compte une case entre deux jetons qui se touchent, en ligne ou en diagonale', () => {
    expect(squares(at(0, 0), at(1, 0))).toBe(1);
    expect(squares(at(0, 0), at(1, 1))).toBe(1);
    expect(squares(at(1, 1), at(0, 0))).toBe(1);
  });

  it('ajoute les cases vides, et prend la plus grande dimension', () => {
    expect(squares(at(0, 0), at(2, 0))).toBe(2);
    expect(squares(at(0, 0), at(4, 1))).toBe(4);
  });

  it('mesure de bord à bord pour les grands jetons', () => {
    const big = at(0, 0, { width: 2, height: 2 });
    expect(squares(big, at(2, 1))).toBe(1);
    expect(squares(big, at(3, 1))).toBe(2);
    expect(squares(at(4, 0), big)).toBe(3);
  });

  it('vaut 0 pour des jetons superposés, et compte l’altitude', () => {
    expect(squares(at(0, 0), at(0, 0))).toBe(0);
    expect(squares(at(0, 0), at(0, 0, { z: 3 }))).toBe(3);
    expect(squares(at(0, 0), at(1, 0, { z: 1 }))).toBe(1);
  });
});

describe('allonge et portée écrites dans un texte', () => {
  it('lit les pieds et les mètres', () => {
    expect(writtenReach('<p>Reach 10</p>')).toBe(10);
    expect(writtenReach('allonge : 3 m')).toBe(10);
    expect(writtenReach('rien de dit')).toBeNull();
  });

  it('reconnaît une attaque qui parle de portée', () => {
    expect(mentionsRange('range 30')).toBe(true);
    expect(mentionsRange('à distance')).toBe(true);
    expect(mentionsRange('orange')).toBe(false);
  });
});
