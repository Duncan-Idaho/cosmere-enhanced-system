// Le repli par le texte, sur des phrases écrites pour l'essai.
import { describe, expect, it } from 'vitest';
import { computeFormula, readEffects, type Resolver } from '../src/catalog/read-text';

const resolver: Resolver = {
  skill: (id) => (id === 'med' ? { rank: 2, mod: 5 } : undefined),
  data: (path) => (path === 'skills.med.rank' ? 2 : undefined),
};
const read = (html: string, rolled = true) => readEffects({ html, rolled }, resolver);
const hit = { target: 'targets', on: 'hit' };

describe('montant', () => {
  it('calcule les rangs, les modificateurs et les références', () => {
    expect(computeFormula('d4', resolver)).toBe('1d4');
    expect(computeFormula('2d6 + @skills.med.rank - 1', resolver)).toBe('2d6+1');
    expect(computeFormula('3 + your ranks in Medicine', resolver)).toBe('5');
    expect(computeFormula('your Medicine modifier', resolver)).toBe('5');
    expect(computeFormula('1d4 + @absent', resolver)).toBeNull();
    expect(computeFormula('1d4 + 1d6', resolver)).toBeNull();
  });
});

describe('Afflicted', () => {
  it('se lit avec son montant, son type et sa durée', () => {
    expect(read('<p>The target is Afflicted [[[/r 1d4]] vital] for 2 rounds.</p>')).toEqual([
      {
        status: 'afflicted',
        ...hit,
        value: { formula: '1d4', damageType: 'vital' },
        duration: { value: 2, units: 'rounds' },
      },
    ]);
    expect(
      read('The foe becomes Afflicted and takes keen damage equal to your ranks in Medicine.'),
    ).toMatchObject([{ value: { formula: '2', damageType: 'keen' } }]);
  });

  it('reste sans valeur quand le texte ne dit pas tout, et ne se répète pas', () => {
    expect(read('Make it Afflicted [1d8]. Then it is Afflicted [1d8].')).toEqual([
      { status: 'afflicted', ...hit, partialValue: { formula: '1d8' } },
    ]);
  });

  it('rend à part ce qui se lit d’un montant incomplet', () => {
    expect(read('The target is Afflicted [1d8].')).toEqual([
      { status: 'afflicted', ...hit, partialValue: { formula: '1d8' } },
    ]);
    expect(read('The target is Afflicted [vital].')).toMatchObject([
      { partialValue: { damageType: 'vital' } },
    ]);
    expect(read('Afflicted [1d4]. Then Afflicted [1d6].')).toHaveLength(2);
  });

  it('ne se lit pas quand le texte le retire ou le mentionne', () => {
    expect(read('Remove Afflicted [1d4 vital]. While Afflicted [1d4 vital], rest.')).toEqual([]);
  });
});

describe('autres états', () => {
  it('se lisent dans une phrase sans condition, avec leur fin', () => {
    expect(read('On a hit, the target becomes Slowed until the end of your next turn.')).toEqual([
      {
        status: 'slowed',
        ...hit,
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ]);
    expect(read('The target is also Stunned until the start of their next turn.')).toEqual([
      { status: 'stunned', ...hit, duration: { value: null, expiry: 'turnStart' } },
    ]);
    expect(read('The target is Prone until the end of the Test Beast’s next turn.')).toMatchObject([
      { status: 'prone', turnOf: 'origin' },
    ]);
    expect(read('It knocks the target Prone.', false)).toEqual([
      { status: 'prone', target: 'targets', on: 'use' },
    ]);
  });

  it('se lisent en liste, avec leur valeur ou leur niveau', () => {
    const self = { target: 'self', on: 'use' };
    expect(read('You become Enhanced [Strength +1] and Exhausted [−2].')).toEqual([
      { status: 'enhanced', ...self, value: { attribute: 'str', amount: 1 } },
      { status: 'exhausted', ...self },
      { status: 'exhausted', ...self },
    ]);
  });

  it('ne se lisent pas dès qu’il y a un choix, une condition ou un test', () => {
    for (const text of [
      'You can spend 1 focus. If you do, the target becomes Prone.',
      'The target becomes Prone or Slowed.',
      'On a failure, the target becomes Stunned.',
      'On a hit, you become Focused.',
      'The target is Prone.',
      'Make a test against a Prone target.',
      'The target cannot become Prone.',
    ]) {
      expect(read(text), text).toEqual([]);
    }
    expect(read('On a success, the target becomes Prone.', false)).toEqual([]);
  });
});
