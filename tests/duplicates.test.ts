import { describe, expect, it } from 'vitest';
import type { EffectTemplate } from '../src/api/types';
import { duplicated } from '../src/rules/duplicates';

const enhanced = (attribute: string, amount: number): EffectTemplate => ({
  status: 'enhanced',
  target: 'self',
  on: 'use',
  value: { attribute, amount },
});
const applies = [enhanced('str', 1), enhanced('spd', 1)];
const bonus = (attribute: string, value: unknown, how: object = { mode: 2 }) => ({
  key: `system.attributes.${attribute}.bonus`,
  value,
  ...how,
});

describe('l’effet d’une action qui donne déjà ce que ses états donnent', () => {
  it('dit quels états le remplacent, dans les deux générations', () => {
    expect(duplicated([bonus('spd', '1')], applies)).toEqual([1]);
    expect(duplicated([bonus('spd', 1, { type: 'add' })], applies)).toEqual([1]);
    expect(duplicated([bonus('str', '1'), bonus('spd', '1')], applies)).toEqual([0, 1]);
    const less: EffectTemplate = { ...enhanced('str', 2), status: 'diminished' };
    expect(duplicated([bonus('str', '-2')], [less])).toEqual([0]);
  });

  it('laisse un effet qui donne autre chose, ou plus', () => {
    expect(duplicated([], applies)).toBeNull();
    expect(duplicated([bonus('str', '2')], applies)).toBeNull();
    expect(duplicated([bonus('wil', '1')], applies)).toBeNull();
    expect(duplicated([bonus('str', '1'), bonus('wil', '1')], applies)).toBeNull();
    expect(duplicated([bonus('str', '1'), bonus('str', '1')], applies)).toBeNull();
    expect(duplicated([bonus('str', '1', { mode: 5 })], applies)).toBeNull();
    expect(
      duplicated([{ key: 'system.attributes.str.value', value: '1', mode: 2 }], applies),
    ).toBeNull();
  });

  it('ne compte que les états posés sur soi à l’usage', () => {
    const change = [bonus('str', '1')];
    expect(duplicated(change, [{ ...applies[0]!, target: 'targets' }])).toBeNull();
    expect(duplicated(change, [{ ...applies[0]!, on: 'hit' }])).toBeNull();
    expect(duplicated(change, undefined)).toBeNull();
  });
});
