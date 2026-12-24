// Les exemples de docs/api.md, compilés contre les types de la proposition (`npm run typecheck`).
import { describe, expect, it } from 'vitest';
import type {
  ActorData,
  Announcements,
  AutomationSetting,
  CosmereEnhancedSystemApi,
  Ref,
  RollModifierData,
} from '../src/api/types';

const on = <K extends keyof Announcements>(name: K, handler: Announcements[K]) => ({
  name,
  handler,
});

export const examples = {
  async states(ces: CosmereEnhancedSystemApi, actor: Ref, target: Ref, item: { uuid: string }) {
    ces.states.has(actor, 'prone');
    const afflicted = ces.states.get(actor, 'afflicted');
    const read = afflicted.instances.map((instance) => [
      instance.label,
      instance.value.formula,
      instance.origin?.name,
      instance.duration,
    ]);

    const posed = await ces.states.apply(target, 'afflicted', {
      value: { formula: '1d4', damageType: 'vital' },
      origin: item.uuid,
      reason: { rule: 'mon-module', label: 'Lame empoisonnée', item: item.uuid },
    });
    const immune = !posed.ok && posed.refused === 'immune';

    await ces.states.apply(target, 'slowed', {
      origin: item.uuid,
      duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      start: { combatant: 'combattant' },
    });

    const removed = await ces.states.remove(actor, 'prone', { reason: { rule: 'prone.standUp' } });
    if (removed.ok && removed.change.undo) await ces.states.restore(removed.change.undo);
    return { read, immune };
  },

  questions(ces: CosmereEnhancedSystemApi, actor: Ref, item: Ref) {
    const data = ces.data(actor);
    return [
      data.speed.walk.value,
      data.speed.walk.explanations,
      data.actions.actionsLost,
      ces.usable(actor, item).allowed,
      ces.stance(actor),
    ];
  },

  rolls(ces: CosmereEnhancedSystemApi, actor: Ref, item: Ref, targets: Ref[]) {
    const roll = ces.rolls.resolve({ actor, item, targets });
    const applied = roll.modifiers.filter((modifier) => modifier.outcome === 'applied');
    return [roll.d20, roll.penalty, applied.map(({ label, source }) => [label, source.uuid])];
  },

  announcements(ces: CosmereEnhancedSystemApi, userId: string) {
    return [
      on('cosmere-enhanced-system.stateChange', (change) => {
        if (change.user !== userId) return;
        void [change.status, change.actor, change.change, change.reason.rule, change.undo];
      }),
      on('cosmere-enhanced-system.rule', (event) => {
        if (event.phase === 'due') void ces.rules.run(event.request);
        else void [event.label, event.changes, event.messages, event.undo];
      }),
      on('cosmere-enhanced-system.init', (api) => {
        api.turns.on('turnStart', 'cosmere-advanced-encounters.refresh', async (turn) => {
          if (turn.actor) void api.data(turn.actor).actions.actionsLost;
          await Promise.resolve();
        });
        api.catalog.register('mon-module', {
          'mon-action': {
            movement: { distance: { rate: 0.5 } },
            states: [
              {
                status: 'slowed',
                target: 'targets',
                on: 'hit',
                duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
                turnOf: 'origin',
              },
            ],
          },
        });
      }),
    ];
  },

  async turns(ces: CosmereEnhancedSystemApi, a: Ref, b: Ref) {
    await ces.turns.settled();
    return [ces.positions.distance(a, b), ces.positions.enemiesWithin(a, 5)];
  },
};

/** Les valeurs de changement d'effet données en exemple. */
const contributions: Record<'rolls' | 'grants', RollModifierData> = {
  rolls: { kind: 'advantage', skills: ['ath'] },
  grants: { kind: 'disadvantage', attack: 'ranged' },
};

const published: Pick<ActorData, 'rolls' | 'grants' | 'costs'> = {
  rolls: [
    {
      id: 'state:exhausted',
      kind: 'penalty',
      value: 2,
      source: { uuid: null, label: 'Exhausted', status: 'exhausted' },
      label: 'Exhausted [2]',
    },
  ],
  grants: [
    {
      id: 'state:prone',
      kind: 'advantage',
      attack: 'melee',
      reach: true,
      source: { uuid: null, label: 'Prone', status: 'prone' },
      label: 'Prone',
    },
  ],
  costs: [
    {
      id: 'state:focused',
      resource: 'foc',
      delta: -1,
      last: true,
      source: { uuid: null, label: 'Focused', status: 'focused' },
      label: 'Focused',
    },
  ],
};

const setting: AutomationSetting = { default: 'manual', rules: { 'afflicted.turnEnd': 'auto' } };

describe('exemples de la proposition d’API', () => {
  it('sont sérialisables : rien que des données', () => {
    for (const value of [contributions, published, setting]) {
      expect(JSON.parse(JSON.stringify(value))).toEqual(value);
    }
    expect(Object.keys(examples)).toHaveLength(5);
  });
});
