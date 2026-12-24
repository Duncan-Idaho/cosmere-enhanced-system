// Règle `stance.combatEnd` : la posture finit avec la rencontre, par le geste du système (« End Stance »).
import type { RuleRequest } from '../api/types';
import { END_STANCE, STANCE_MODALITY } from '../stances/definitions';
import { actorOf, hooks, translate } from './environment';
import { registerRule, trigger } from './rules';
import { stanceOf } from './stance';
import type { ActorDocument } from './types';

/** La posture relevée à la fin de la rencontre : une autre, prise depuis, reste. */
const holds = ({ actor, data }: RuleRequest) => stanceOf(actorOf(actor)) === data.stance;

async function play({ actor: uuid }: RuleRequest) {
  const actor = actorOf(uuid);
  // Pas `clearMode` : il ne désactive pas l'effet de la posture.
  await actor.setMode!(STANCE_MODALITY, END_STANCE);
  return { label: translate('CES.Events.StanceDone', { name: actor.name }) };
}

export function registerStanceEnd(): void {
  registerRule('stance.combatEnd', { applies: holds, play });
  hooks().on(
    'deleteCombat',
    (combat: { id: string; combatants: Iterable<{ actor: ActorDocument | null }> }) => {
      if (!game.users!.activeGM?.isSelf) return;
      const actors = new Set([...combat.combatants].map(({ actor }) => actor));
      for (const actor of actors) {
        const stance = actor && stanceOf(actor);
        if (!actor || !stance) continue;
        void trigger(
          { rule: 'stance.combatEnd', actor: actor.uuid, combat: combat.id, data: { stance } },
          translate('CES.Events.StanceDue', { name: actor.name }),
        );
      }
    },
  );
}
