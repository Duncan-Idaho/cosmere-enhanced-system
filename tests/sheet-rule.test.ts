import { describe, expect, it } from 'vitest';
import { checkRule } from '../src/catalog/validate';
import { contributionOf } from '../src/sheet/contribution-form';
import { addEntry, entriesOf, flagOf, removeEntry, setRank } from '../src/sheet/rule-edit';
import { applyLine, contributionLines, otherLines, type Words } from '../src/sheet/rule-lines';

const words: Words = {
  t: (key, data) => `${key.replace('CES.', '')}${data ? JSON.stringify(data) : ''}`,
  status: (id) => id,
  skill: (id) => id,
  attribute: (id) => id,
  damage: (id) => id,
  duration: ({ expiry }) => `fin ${expiry}`,
};

describe('les conditions saisies', () => {
  it('donnent le drapeau de « Se relever » (docs/api.md, § 7), sans JSON', () => {
    let flag = addEntry({}, { kind: 'has', status: 'prone' });
    for (const status of ['restrained', 'immobilized', 'unconscious'] as const) {
      flag = addEntry(flag, { kind: 'lacks', status });
    }
    flag = addEntry(flag, { kind: 'removeSelf', status: 'prone' });
    expect(flag).toEqual({
      requires: { has: ['prone'], lacks: ['restrained', 'immobilized', 'unconscious'] },
      removes: [{ status: 'prone', from: 'self' }],
    });
    expect(() => checkRule(flag, 'test')).not.toThrow();
  });

  it('rangent les cibles et le rang à leur place, sans doublon', () => {
    let flag = addEntry({}, { kind: 'targetHas', status: 'dead' });
    flag = addEntry(flag, { kind: 'targetHas', status: 'dead' });
    flag = setRank(flag, { skill: 'med', min: 1 });
    flag = addEntry(flag, { kind: 'removeTargets', status: 'unconscious' });
    expect(flag).toEqual({
      requires: { skillRank: { skill: 'med', min: 1 }, targets: { has: ['dead'] } },
      removes: [{ status: 'unconscious', from: 'targets' }],
    });
  });

  it('retirées, ne laissent pas de clé vide, et gardent les champs que la section ne montre pas', () => {
    const flag = { allowedWhile: ['unconscious' as const], requires: { has: ['prone' as const] } };
    expect(removeEntry(flag, { kind: 'has', status: 'prone' })).toEqual({
      allowedWhile: ['unconscious'],
    });
    expect(setRank({ requires: { skillRank: { skill: 'med', min: 2 } } }, null)).toEqual({});
    expect(flag.requires.has).toEqual(['prone']);
  });

  it('se relisent comme elles ont été saisies', () => {
    const flag = addEntry(addEntry({}, { kind: 'targetLacks', status: 'dead' }), {
      kind: 'removeTargets',
      status: 'slowed',
    });
    expect(entriesOf(flag)).toEqual([
      { kind: 'targetLacks', status: 'dead' },
      { kind: 'removeTargets', status: 'slowed' },
    ]);
  });

  it('la copie d’une règle héritée ne reprend ni les effets ni ce qui s’hérite', () => {
    expect(
      flagOf({
        movement: { distance: { rate: 1 } },
        applies: [{ status: 'slowed', target: 'targets', on: 'hit' }],
        offers: [{ rule: 'life.return' }],
        texts: ['0123456789ab'],
      }),
    ).toEqual({ movement: { distance: { rate: 1 } } });
    const infusions = {
      infuses: { surge: 'grv', into: ['self' as const] },
      recovers: true,
      infusionReach: { feet: 20 },
    };
    expect(flagOf(infusions)).toEqual(infusions);
  });
});

describe('un changement saisi', () => {
  it.each([
    ['rolls', { kind: 'disadvantage', value: '1', die: 'd20' }, { kind: 'disadvantage' }],
    [
      'rolls',
      { kind: 'penalty', value: '1', perLevel: 'true' },
      { kind: 'penalty', value: 1, perLevel: true },
    ],
    [
      'grants',
      { kind: 'advantage', attack: 'melee', reach: 'true', anyTarget: 'false' },
      { kind: 'advantage', attack: 'melee', reach: true },
    ],
    [
      'costs',
      { resource: 'foc', delta: '-1', last: 'true' },
      { resource: 'foc', delta: -1, last: true },
    ],
    ['speed', { speed: 'half', mode: '' }, { kind: 'half' }],
    [
      'actions',
      { actionsLost: '2', reactionsLost: '', noFastTurn: 'true' },
      { actionsLost: 2, fastTurn: false },
    ],
  ] as const)('%s : %j', (name, given, data) => {
    expect(contributionOf(name, given)).toEqual(data);
  });

  it('incomplet, n’est pas écrit', () => {
    expect(contributionOf('rolls', { kind: 'bonus', value: '' })).toBeNull();
    expect(contributionOf('costs', { resource: 'foc', delta: '' })).toBeNull();
    expect(contributionOf('actions', {})).toBeNull();
  });
});

describe('les phrases', () => {
  it('disent un effet posé, sa valeur, sa cible et sa fin', () => {
    expect(
      applyLine(words, {
        status: 'afflicted',
        value: { formula: '1d4', damageType: 'vital' },
        target: 'targets',
        on: 'graze',
        duration: { expiry: 'turnEnd' },
        turnOf: 'origin',
      }),
    ).toBe(
      'afflicted [1d4 vital] · Item.Target.targets · Item.On.graze · fin turnEnd · Item.TurnOfOrigin',
    );
  });

  it('disent les changements et le reste de la règle', () => {
    expect(contributionLines(words, { costs: [{ resource: 'foc', delta: -1 }] })).toEqual([
      'Source.Explained{"source":"Item.Change.costs","text":"Item.Resource.foc -1"}',
    ]);
    expect(
      otherLines(words, { allowedWhile: ['unconscious'], offers: [{ rule: 'life.return' }] }),
    ).toEqual(['Item.AllowedWhile{"statuses":"unconscious"}', 'Item.Offer.LifeReturn']);
  });
});
