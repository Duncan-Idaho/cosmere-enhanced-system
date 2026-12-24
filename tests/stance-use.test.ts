import { describe, expect, it } from 'vitest';
import { takesStance, talentStance, type UsedAction } from '../src/rules/stance-use';

const action = (
  id: string,
  over: Partial<UsedAction> = {},
  talent = 'posture-essai',
): UsedAction => ({
  type: 'action',
  system: { id },
  parent: { type: 'talent', system: { id: talent, modality: 'stance' } },
  ...over,
});

describe('posture prise par l’action d’un talent', () => {
  it('rend l’identifiant du talent, même écrit sans tirets par l’action', () => {
    expect(talentStance(action('posture-essai'))).toBe('posture-essai');
    expect(talentStance(action('posture-essai', {}, 'postureessai'))).toBe('postureessai');
  });

  it('laisse au système ce qui porte la modalité, et ignore les autres actions du talent', () => {
    expect(
      talentStance(
        action('posture-essai', { system: { id: 'posture-essai', modality: 'stance' } }),
      ),
    ).toBeNull();
    expect(talentStance(action('riposte'))).toBeNull();
    expect(talentStance(action('posture-essai', { parent: null }))).toBeNull();
    expect(talentStance(action('posture-essai', { type: 'talent' }))).toBeNull();
  });

  it('suit la règle, sauf choix contraire', () => {
    expect([takesStance('rule', 'auto'), takesStance('rule', 'manual')]).toEqual([true, false]);
    expect([takesStance('always', 'manual'), takesStance('never', 'auto')]).toEqual([true, false]);
  });
});
