import { describe, expect, it } from 'vitest';
import type { RollModifier, RollModifierData, StatusId } from '../src/api/types';
import { resolveRoll, type RollSubject, type Target } from '../src/rolls/resolve';

const entry = (
  data: RollModifierData,
  status?: StatusId,
  id = status ? `state:${status}` : 'effect:x:0',
): RollModifier => ({
  ...data,
  id,
  source: { uuid: id, label: status ?? id, ...(status ? { status } : {}) },
  label: status ?? id,
});

const test = (over: Partial<RollSubject> = {}): RollSubject => ({
  skill: 'ath',
  attribute: 'str',
  attack: null,
  item: null,
  opportunity: null,
  ...over,
});
const melee = test({ skill: 'hwp', attack: 'melee' });

const target = (uuid: string, grants: RollModifier[], over: Partial<Target> = {}): Target => ({
  uuid,
  grants,
  hidden: false,
  inReach: true,
  ...over,
});

const prone = entry({ kind: 'advantage', attack: 'melee', reach: true }, 'prone');
const braced = entry({ kind: 'disadvantage', attack: true }, 'braced');
const outcomes = (result: ReturnType<typeof resolveRoll>) =>
  result.modifiers.map(({ source, outcome }) => `${source.label} ${outcome}`);

describe('jet résolu', () => {
  it('ne retient que ce qui s’applique à ce jet', () => {
    const own = [
      entry({ kind: 'advantage', skills: ['inm'] }),
      entry({ kind: 'disadvantage', attributes: ['str'] }, 'restrained'),
      entry({ kind: 'penalty', value: 2 }, 'exhausted'),
      entry({ kind: 'bonus', value: 1, items: ['autre'] }),
    ];
    const result = resolveRoll(own, test());
    expect(result).toMatchObject({ d20: 'disadvantage', plot: 'none', bonus: 0, penalty: 2 });
    expect(outcomes(result)).toEqual(['restrained applied', 'exhausted applied']);
  });

  it('annule un avantage par un désavantage, et dit l’avantage en trop', () => {
    const own = [
      entry({ kind: 'advantage' }, 'empowered'),
      entry({ kind: 'disadvantage' }, 'restrained'),
      entry({ kind: 'advantage', skills: ['ath'] }),
      entry({ kind: 'advantage' }, undefined, 'effect:y:0'),
    ];
    const result = resolveRoll(own, test());
    expect(result.d20).toBe('advantage');
    expect(result.modifiers.map(({ outcome }) => outcome)).toEqual([
      'cancelled',
      'cancelled',
      'applied',
      'spare',
    ]);
  });

  it('garde le dé d’intrigue à part, et le meilleur seuil', () => {
    const own = [
      entry({ kind: 'advantage', die: 'plot' }),
      entry({ kind: 'opportunity', value: 19 }, undefined, 'effect:a:0'),
      entry({ kind: 'opportunity', value: 17 }, undefined, 'effect:b:0'),
      entry({ kind: 'complication', value: 2 }, undefined, 'effect:c:0'),
      entry({ kind: 'note', text: 'x' }, 'determined'),
    ];
    const result = resolveRoll(own, test());
    expect(result).toMatchObject({
      d20: 'none',
      plot: 'advantage',
      opportunity: 17,
      complication: 2,
    });
    expect(result.modifiers.at(-1)!.outcome).toBe('note');
  });

  it('abaisse le seuil d’une posture depuis celui de l’action', () => {
    const stance = entry({ kind: 'opportunity', value: 18, attack: true }, undefined, 'stance:a');
    expect(resolveRoll([stance], melee).opportunity).toBe(18);
    expect(resolveRoll([stance], { ...melee, opportunity: 19 }).opportunity).toBe(17);
  });

  it('ne compte qu’une fois une entrée écrite pour deux portées', () => {
    const own = [
      entry({ kind: 'opportunity', value: 18, skills: ['hwp'] }, undefined, 'stance:b'),
      { ...entry({ kind: 'opportunity', value: 18, attack: true }, undefined, 'stance:b:1') },
    ].map((e) => ({ ...e, source: { uuid: 'talent', label: 'posture' } }));
    expect(resolveRoll(own, melee).modifiers).toHaveLength(1);
  });

  it('joint ce que donnent les cibles, à portée pour Prone', () => {
    const near = resolveRoll([], melee, [target('a', [prone])]);
    expect(near).toMatchObject({ d20: 'advantage' });
    expect(near.modifiers[0]).toMatchObject({ target: 'a', outcome: 'applied' });
    expect(resolveRoll([], melee, [target('a', [prone], { inReach: false })]).d20).toBe('none');
    expect(resolveRoll([], { ...melee, attack: 'ranged' }, [target('a', [prone])]).d20).toBe(
      'none',
    );
    expect(resolveRoll([], test(), [target('a', [braced])]).modifiers).toEqual([]);
  });

  it('compte pour toute l’attaque une entrée `anyTarget` qu’une seule cible donne', () => {
    const any = entry({ kind: 'disadvantage', attack: true, anyTarget: true }, 'braced');
    const some = resolveRoll([], melee, [target('a', [any]), target('b', [])]);
    expect(some.d20).toBe('disadvantage');
    expect(some.modifiers).toMatchObject([{ target: 'a', outcome: 'partial' }]);
    // Elle annule un avantage, et reste dite partielle : le module nomme les cibles.
    const empowered = entry({ kind: 'advantage' }, 'empowered');
    const cancelled = resolveRoll([empowered], melee, [target('a', [any]), target('b', [])]);
    expect(cancelled.d20).toBe('none');
    expect(outcomes(cancelled)).toEqual(['empowered cancelled', 'braced partial']);
    // Toutes les cibles : rien de partiel.
    const all = resolveRoll([], melee, [target('a', [any]), target('b', [any])]);
    expect(outcomes(all)).toEqual(['braced applied', 'braced applied']);
    expect(resolveRoll([], melee, [target('a', [any], { hidden: true })]).d20).toBe('none');
  });

  it('ne compte que ce que toutes les cibles donnent', () => {
    const some = resolveRoll([], melee, [target('a', [braced]), target('b', [])]);
    expect(some.d20).toBe('none');
    expect(outcomes(some)).toEqual(['braced partial']);
    const all = resolveRoll([], melee, [target('a', [braced]), target('b', [braced])]);
    expect(all.d20).toBe('disadvantage');
    expect(outcomes(all)).toEqual(['braced applied', 'braced applied']);
  });

  it('ne lit rien d’un jeton caché', () => {
    const result = resolveRoll([], melee, [target('a', [braced], { hidden: true })]);
    expect(result.modifiers).toEqual([]);
    expect(
      resolveRoll([], melee, [target('a', [braced]), target('b', [braced], { hidden: true })]).d20,
    ).toBe('none');
  });

  it('n’applique pas Prone à une attaque qui peut être à distance', () => {
    const doubtful: RollSubject = { ...melee, attack: 'unknown', doubtful: true };
    const result = resolveRoll([], doubtful, [target('a', [prone])]);
    expect(result.d20).toBe('none');
    expect(outcomes(result)).toEqual(['prone note']);
  });
});
