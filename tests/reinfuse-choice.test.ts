import { describe, expect, it } from 'vitest';
import { allot, createTurnLimit, preselect, asList } from '../src/infusions/choice';

const entry = (id: string, illusion = false, blocked = false) => ({ id, illusion, blocked });

describe('réinfuser : le choix de la fenêtre', () => {
  it('des boutons radio jusqu’à 4 infusions, une liste à partir de 5', () => {
    expect([asList(1), asList(4), asList(5)]).toEqual([false, false, true]);
  });

  it('au début du tour, rien n’est choisi d’avance', () => {
    expect(preselect([entry('a'), entry('i', true)], { from: 'turn' })).toEqual({
      pick: '',
      illusion: '',
    });
  });

  it('depuis l’action, la seule infusion à portée, sinon aucune', () => {
    const from = { from: 'action' } as const;
    expect(preselect([entry('a'), entry('b', false, true)], from).pick).toBe('a');
    expect(preselect([entry('i', true)], from)).toEqual({ pick: '', illusion: 'i' });
    expect(preselect([entry('a'), entry('b')], from)).toEqual({ pick: '', illusion: '' });
    expect(preselect([entry('a'), entry('i', true)], from)).toEqual({ pick: '', illusion: '' });
    expect(preselect([entry('a', false, true)], from).pick).toBe('');
  });

  it('depuis le bouton d’une infusion, celle-ci, sauf hors de portée', () => {
    const entries = [entry('a'), entry('b'), entry('i', true), entry('c', false, true)];
    expect(preselect(entries, { from: 'sheet', id: 'b' })).toEqual({ pick: 'b', illusion: '' });
    expect(preselect(entries, { from: 'sheet', id: 'i' })).toEqual({ pick: '', illusion: 'i' });
    expect(preselect(entries, { from: 'sheet', id: 'c' })).toEqual({ pick: '', illusion: '' });
  });

  it('l’investiture ne passe jamais sous 0, infusions sur soi comprises', () => {
    // 4 d'investiture, 2 infusions sur soi continuées : il en reste 2.
    expect(allot([9, 9], 4, 2)).toEqual({ points: [2, 0], left: 0 });
    expect(allot([1, 9], 4, 0)).toEqual({ points: [1, 3], left: 0 });
    expect(allot([-3, Number.NaN, 1.9], 2, 0)).toEqual({ points: [0, 0, 1], left: 1 });
    expect(allot([1], 1, 3)).toEqual({ points: [0], left: 0 });
  });
});

describe('réinfuser : une seule fois par tour', () => {
  it('une partie prise ne se reprend qu’au tour suivant de son auteur', () => {
    const limit = createTurnLimit();
    expect(limit.take('c1', 'hero', 'one')).toBe(true);
    expect(limit.take('c1', 'hero', 'one')).toBe(false);
    // Les illusions ont leur propre compte, et un autre auteur aussi.
    expect(limit.take('c1', 'hero', 'illusions')).toBe(true);
    expect(limit.take('c1', 'other', 'one')).toBe(true);
    limit.newTurn('c1', 'hero');
    expect([limit.taken('c1', 'hero', 'one'), limit.taken('c1', 'other', 'one')]).toEqual([
      false,
      true,
    ]);
    expect(limit.taken('c1', 'hero', 'illusions')).toBe(false);
  });

  it('une réinfusion refusée ou annulée ne compte pas', () => {
    const limit = createTurnLimit();
    limit.take('c1', 'hero', 'one');
    limit.release('c1', 'hero', 'one');
    expect(limit.take('c1', 'hero', 'one')).toBe(true);
  });
});
