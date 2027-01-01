import { describe, expect, it } from 'vitest';
import type { TurnStep } from '../src/api/types';
import { closes, readCard, reported, spends, type Waiting } from '../src/infusions/later';

const waiting: Waiting = {
  request: {
    rule: 'infusion.upkeep',
    actor: 'Actor.a',
    combat: 'c',
    data: { round: 2, infusions: ['i'] },
  },
  label: '',
  own: [],
  external: ['i'],
};

describe('décider plus tard', () => {
  it.each<[TurnStep, string | null, number, boolean]>([
    ['turnEnd', 'Actor.a', 2, true],
    ['turnEnd', 'Actor.b', 2, false],
    // Le second tour d'un boss, ou un tour rejoué après un retour en arrière.
    ['turnStart', 'Actor.a', 2, false],
    ['turnStart', 'Actor.a', 3, true],
    ['turnStart', 'Actor.b', 2, true],
    ['roundStart', null, 2, false],
    ['roundEnd', null, 2, true],
    ['combatEnd', null, 2, true],
  ])('%s de %s au round %i : %s', (step, actor, round, expected) => {
    expect(closes({ step, combat: 'c', actor, round }, waiting)).toBe(expected);
    expect(closes({ step, combat: 'autre', actor, round }, waiting)).toBe(false);
  });

  it('lit ce qui se maintient, et une carte d’avant qui n’en dit rien', () => {
    const card = { ...waiting, settled: false, maintained: ['Actor.a.Item.x'], phase: 2 };
    expect(readCard(card)).toEqual(card);
    expect(readCard({ ...card, maintained: 'Actor.a.Item.x' })).toBeNull();
  });

  it('ne dépense que s’il y a des infusions', () => {
    expect(spends(waiting)).toBe(true);
    const request = { ...waiting.request, data: { round: 2, infusions: [] } };
    expect(spends({ ...waiting, request })).toBe(false);
  });

  it('ne lit que ses propres cartes, bien formées', () => {
    const card = { ...waiting, settled: false };
    expect(readCard(card)).toEqual(card);
    for (const bad of [
      undefined,
      null,
      {},
      { ...card, own: 'i' },
      { ...card, request: { ...card.request, rule: 'health.zero' } },
      { ...card, request: { ...card.request, combat: undefined } },
      { ...card, request: { ...card.request, data: {} } },
    ]) {
      expect(readCard(bad)).toBeNull();
    }
  });
});

describe('reported', () => {
  it('copie la demande avec `data.reported`, sans toucher à celle de la carte', () => {
    const request = { rule: 'infusion.upkeep' as const, actor: 'a', data: { round: 2 } };
    expect(reported(request)).toEqual({ ...request, data: { round: 2, reported: true } });
    expect(request.data).toEqual({ round: 2 });
  });
});
