import { describe, expect, it } from 'vitest';
import type { ActionRule } from '../src/api/types';
import { allowedStatuses, partition, unmetRequirement, unmetTarget } from '../src/rules/action-use';

const part = (rule: ActionRule, from: 'item' | 'module' | 'builtin' | 'text', announce = false) =>
  partition(rule, { from, systemId: 'x', announce });

describe('ce qui suit la règle et ce qui est seulement proposé', () => {
  const braced = { status: 'braced', target: 'self', on: 'use' } as const;
  const slowed = { status: 'slowed', target: 'targets', on: 'use' } as const;

  it('suit la règle : écrit sur l’objet, ou catalogue quand le réglage le dit', () => {
    for (const from of ['item', 'module', 'builtin'] as const) {
      expect(part({ applies: [slowed] }, from)).toEqual({
        follow: { applies: [0], removes: [] },
        offered: { applies: [], removes: [] },
      });
    }
  });

  it('propose seulement le catalogue et la liste intégrée quand le réglage le dit, sauf Brace', () => {
    const rule: ActionRule = {
      applies: [braced, slowed],
      removes: [{ status: 'prone', from: 'self' }],
    };
    expect(partition(rule, { from: 'builtin', systemId: 'brace', announce: true })).toEqual({
      follow: { applies: [0, 1], removes: [0] },
      offered: { applies: [], removes: [] },
    });
    expect(part(rule, 'module', true)).toEqual({
      follow: { applies: [], removes: [] },
      offered: { applies: [0, 1], removes: [0] },
    });
    // Ce qui est écrit sur l'objet suit toujours la règle.
    expect(part(rule, 'item', true).offered).toEqual({ applies: [], removes: [] });
  });

  it('laisse à la pose de l’infusion l’effet qui en est le corps', () => {
    const rule: ActionRule = { applies: [{ ...slowed, on: 'infuse' }, braced] };
    expect(part(rule, 'item')).toEqual({
      follow: { applies: [1], removes: [] },
      offered: { applies: [], removes: [] },
    });
  });

  it('propose ce que le socle ne peut pas faire seul, sans rien faire deux fois', () => {
    const rule: ActionRule = {
      applies: [
        { status: 'prone', target: 'targets', on: 'hit' },
        { status: 'afflicted', target: 'targets', on: 'use' },
        {
          status: 'afflicted',
          target: 'targets',
          on: 'use',
          value: { formula: '1', damageType: 'vital' },
        },
      ],
    };
    const { follow, offered } = part(rule, 'module');
    expect(follow.applies).toEqual([2]);
    expect(offered.applies).toEqual([0, 1]);
  });

  it('propose seulement ce qui attend la touche ou l’effleurement, en manuel comme en auto', () => {
    const rule: ActionRule = { applies: [{ status: 'prone', target: 'targets', on: 'graze' }] };
    for (const from of ['item', 'module', 'builtin'] as const) {
      for (const announce of [false, true]) {
        expect(part(rule, from, announce)).toEqual({
          follow: { applies: [], removes: [] },
          offered: { applies: [0], removes: [] },
        });
      }
    }
  });

  it('propose un montant vide, lu d’un effet qui ne le dit pas', () => {
    const rule: ActionRule = {
      applies: [
        {
          status: 'afflicted',
          target: 'targets',
          on: 'use',
          value: { formula: '', damageType: '' },
        },
      ],
    };
    expect(part(rule, 'item').offered.applies).toEqual([0]);
  });

  it('propose tout ce qui vient du texte', () => {
    expect(part({ applies: [slowed] }, 'text').offered.applies).toEqual([0]);
  });
});

describe('ce qu’il faut pour utiliser une action', () => {
  const actor = (statuses: string[], rank = 0) => ({
    has: (status: string) => statuses.includes(status),
    rank: () => rank,
  });

  it('nomme ce qui manque ou ce qui l’interdit', () => {
    const rule: ActionRule = { requires: { has: ['prone'], lacks: ['restrained'] } };
    expect(unmetRequirement(rule, actor([]))).toEqual({ kind: 'has', status: 'prone' });
    expect(unmetRequirement(rule, actor(['prone', 'restrained']))).toEqual({
      kind: 'lacks',
      status: 'restrained',
    });
    expect(unmetRequirement(rule, actor(['prone']))).toBeNull();
    expect(unmetRequirement({}, actor([]))).toBeNull();
  });

  it('compare le rang de compétence', () => {
    const rule: ActionRule = { requires: { skillRank: { skill: 'med', min: 1 } } };
    expect(unmetRequirement(rule, actor([], 0))).toEqual({
      kind: 'skillRank',
      skill: 'med',
      min: 1,
    });
    expect(unmetRequirement(rule, actor([], 1))).toBeNull();
  });

  it('exige une cible, et que toutes conviennent', () => {
    const rule: ActionRule = { requires: { targets: { has: ['unconscious'], lacks: ['dead'] } } };
    const [down, up, dead] = [actor(['unconscious']), actor([]), actor(['unconscious', 'dead'])];
    expect(unmetTarget(rule, [])).toBe('none');
    expect(unmetTarget(rule, [down, down])).toBeNull();
    expect(unmetTarget(rule, [down, up])).toEqual({
      kind: 'has',
      status: 'unconscious',
      target: up,
    });
    expect(unmetTarget(rule, [dead])).toEqual({ kind: 'lacks', status: 'dead', target: dead });
    // Qui l'utilise n'est pas jugé là-dessus.
    expect(unmetRequirement(rule, actor([]))).toBeNull();
    for (const free of [{}, { requires: { has: ['prone'] } }, { requires: { targets: {} } }]) {
      expect(unmetTarget(free as ActionRule, [])).toBeNull();
    }
  });

  it('exiger un état, c’est être permise sous cet état', () => {
    expect(allowedStatuses({ requires: { has: ['unconscious'] } })).toEqual(['unconscious']);
    expect(allowedStatuses({ allowedWhile: ['unconscious'] })).toEqual(['unconscious']);
    expect(allowedStatuses({ requires: { targets: { has: ['unconscious'] } } })).toEqual([]);
    expect(allowedStatuses(null)).toEqual([]);
  });
});
