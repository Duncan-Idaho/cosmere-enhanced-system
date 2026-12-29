import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activateStanceEffect,
  registerStanceRemoval,
  stanceEffect,
  stanceOf,
} from '../src/foundry/stance';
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

interface Holder {
  system: { id: string; modality: string | null };
  items?: Holder[];
}

/** Un personnage qui tient la posture d’essai, avec ce qu’il reste de ses objets. */
function holding(items: Holder[], mode = 'posture-essai') {
  const setMode = vi.fn(() => Promise.resolve());
  const actor = {
    documentName: 'Actor',
    uuid: 'Actor.a',
    items,
    getMode: () => mode,
    setMode,
    allApplicableEffects: () => [],
  };
  return { actor: actor as unknown as ActorDocument, setMode };
}
const talent = { system: { id: 'posture-essai', modality: 'stance' } };

/** Comme un talent du pack du système : seule l'action qu'il contient porte la modalité. */
const carriedByAction = {
  system: { id: 'posture-essai', modality: null },
  items: [{ system: { id: 'posture-essai', modality: 'stance' } }],
};

describe('posture que seule l’action du talent porte', () => {
  it('est tenue', () => {
    expect(stanceOf(holding([carriedByAction]).actor)).toBe('posture-essai');
  });

  it('pas quand l’action contenue est d’une autre posture', () => {
    const other = {
      ...carriedByAction,
      items: [{ system: { id: 'autre-posture', modality: 'stance' } }],
    };
    expect(stanceOf(holding([other]).actor)).toBeNull();
  });
});

describe('posture dont le talent n’est plus là', () => {
  it('avec le talent, elle est tenue et compte', () => {
    const { actor } = holding([talent]);
    expect(stanceOf(actor)).toBe('posture-essai');
    expect(Object.keys(stanceEffect(actor)!.own)).toEqual(['rolls', 'costs']);
  });

  it('sans le talent, ni posture, ni remise, ni avantage', () => {
    for (const items of [[], [{ system: { id: 'posture-essai', modality: null } }]]) {
      const { actor } = holding(items);
      expect(stanceOf(actor)).toBeNull();
      expect(stanceEffect(actor)).toBeNull();
    }
  });
});

describe('retrait du talent de la posture tenue', () => {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  afterEach(() => void vi.unstubAllGlobals());

  const remove = (item: object, parent: ActorDocument | null, user = 'me') => {
    vi.stubGlobal('Hooks', {
      on: (name: string, handler: (...args: unknown[]) => void) => listeners.set(name, handler),
    });
    vi.stubGlobal('game', { user: { id: 'me' } });
    registerStanceRemoval();
    listeners.get('deleteItem')!({ ...item, parent }, {}, user);
  };

  it('la quitte par le geste du système, pour que la remise du talent ne la reprenne pas', () => {
    const { actor, setMode } = holding([]);
    remove(talent, actor);
    expect(setMode.mock.calls).toEqual([['stance', 'end-stance']]);
  });

  it('la quitte aussi quand seule l’action du talent retiré la portait', () => {
    const { actor, setMode } = holding([]);
    remove(carriedByAction, actor);
    expect(setMode.mock.calls).toEqual([['stance', 'end-stance']]);
  });

  it('ne fait rien quand un autre objet la porte encore', () => {
    const { actor, setMode } = holding([talent]);
    remove(talent, actor);
    expect(setMode).not.toHaveBeenCalled();
  });

  it('ne fait rien pour un autre objet, une autre posture, un autre client ou hors personnage', () => {
    const { actor, setMode } = holding([]);
    remove({ system: { id: 'posture-essai', modality: null } }, actor);
    remove({ system: { id: 'autre-posture', modality: 'stance' } }, actor);
    remove(talent, actor, 'other');
    remove(talent, null);
    remove(talent, holding([], 'end-stance').actor);
    expect(setMode).not.toHaveBeenCalled();
  });
});

describe('effet d’une posture dont le talent n’a pas la modalité', () => {
  /** Un personnage avec ce talent, dont l’effet est enregistré désactivé. */
  function character(modality: string | null, mode: string) {
    const effect = { disabled: true, _source: { disabled: true } };
    const item = {
      system: { id: 'posture-essai', modality },
      items: [{ system: { id: 'posture-essai', modality: 'stance' } }],
      effects: [effect],
    };
    const actor = { items: [item], getMode: () => mode } as unknown as ActorDocument;
    return { actor, effect };
  }

  it('l’active en mémoire tant que la posture est tenue, puis rend la valeur enregistrée', () => {
    const { actor, effect } = character(null, 'posture-essai');
    activateStanceEffect(actor, true);
    expect(effect).toEqual({ disabled: false, _source: { disabled: true } });
    activateStanceEffect(actor, false);
    expect(effect.disabled).toBe(true);
  });

  it('ne l’active pas pour une autre posture', () => {
    const { actor, effect } = character(null, 'end-stance');
    activateStanceEffect(actor, true);
    expect(effect.disabled).toBe(true);
  });

  it('laisse au système un talent qui a la modalité', () => {
    const { actor, effect } = character('stance', 'posture-essai');
    activateStanceEffect(actor, true);
    expect(effect.disabled).toBe(true);
  });
});
