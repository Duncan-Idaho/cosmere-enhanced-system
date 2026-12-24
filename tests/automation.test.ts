import { describe, expect, it } from 'vitest';
import { normalize, ruleMode, setting } from '../src/rules/automation';
import { RULE_IDS } from '../src/rules/ids';

describe('réglage automation', () => {
  it('est tout en manuel par défaut, et quand la valeur est illisible', () => {
    for (const value of [undefined, null, 'auto', {}, { default: 'x', rules: { x: 'auto' } }]) {
      expect(normalize(value)).toEqual({ default: 'manual', rules: {} });
    }
  });

  it('fait suivre le choix général à chaque règle qui n’a pas le sien', () => {
    const value = normalize({ default: 'auto', rules: { 'speed.net': 'manual' } });
    expect(ruleMode(value, 'speed.net')).toBe('manual');
    expect(ruleMode(value, 'braced.end')).toBe('auto');
  });

  it('ne garde que les règles qui diffèrent du choix général', () => {
    const modes = Object.fromEntries(RULE_IDS.map((id) => [id, 'auto' as const]));
    expect(setting('auto', { ...modes, 'speed.net': 'manual' })).toEqual({
      default: 'auto',
      rules: { 'speed.net': 'manual' },
    });
  });
});
