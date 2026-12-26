import { describe, expect, it, vi } from 'vitest';
import { stanceEffect } from '../src/foundry/stance';
import type { ActorDocument } from '../src/foundry/types';

vi.mock('../src/catalog/fingerprint', () => ({ fingerprint: (id: string) => id }));
vi.mock('../src/stances/definitions', () => ({
  STANCE_MODALITY: 'stance',
  END_STANCE: 'end-stance',
  STANCES: {
    'posture-essai': {
      rolls: [{ kind: 'advantage', skills: ['agi'] }],
      costs: [{ resource: 'foc', delta: -1, items: ['esquive'] }],
    },
  },
}));

const ownRolls = {
  key: 'flags.cosmere-enhanced-system.rolls',
  value: JSON.stringify({ kind: 'advantage', skills: ['ins'] }),
};

/** Pendant une duplication ou un import, ni l'acteur, ni ses objets, ni leurs effets n'ont d'UUID. */
function duplicated(effects: { onTalent: boolean; active?: boolean }[]) {
  const talent = {
    uuid: null,
    name: 'Posture d’essai',
    system: { id: 'posture-essai', modality: 'stance' },
  };
  const all = effects.map(({ onTalent, active = true }) => ({
    uuid: null,
    active,
    parent: onTalent ? talent : null,
    changes: [ownRolls],
    system: {},
  }));
  return {
    uuid: null,
    items: [talent],
    getMode: () => 'posture-essai',
    allApplicableEffects: () => all,
  } as unknown as ActorDocument;
}

describe('posture d’un personnage pas encore créé', () => {
  it('se calcule sans UUID, avec un effet actif étranger à la posture', () => {
    const effect = stanceEffect(duplicated([{ onTalent: false }]));
    expect(Object.keys(effect!.own)).toEqual(['rolls', 'costs']);
  });

  it('laisse toujours la parole à l’effet du talent', () => {
    const effect = stanceEffect(duplicated([{ onTalent: true }]));
    expect(Object.keys(effect!.own)).toEqual(['costs']);
  });

  it('ignore un effet inactif du talent', () => {
    const effect = stanceEffect(duplicated([{ onTalent: true, active: false }]));
    expect(Object.keys(effect!.own)).toEqual(['rolls', 'costs']);
  });
});
