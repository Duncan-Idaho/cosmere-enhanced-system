// Règle `stance.combatEnd` : la posture finit avec la rencontre, par le geste du système (« End Stance »).
import type { RuleRequest } from '../api/types';
import { END_STANCE, STANCE_MODALITY } from '../stances/definitions';
import { actorOf, translate } from './environment';
import { registerRule, trigger } from './rules';
import { stanceOf } from './stance';
import type { StepContext } from './turns';
import type { ActorDocument } from './types';

/** La posture relevée à la fin de la rencontre : une autre, prise depuis, reste. */
const holds = ({ actor, data }: RuleRequest) => stanceOf(actorOf(actor)) === data.stance;

async function play({ actor: uuid }: RuleRequest) {
  const actor = actorOf(uuid);
  // Pas `clearMode` : il ne désactive pas l'effet de la posture.
  await actor.setMode!(STANCE_MODALITY, END_STANCE);
  return { label: translate('CES.Events.StanceDone', { name: actor.name }) };
}

/** La fin de la rencontre : une étape de la file (rules/turn.ts). */
export async function endStanceWithCombat({ combat }: Pick<StepContext, 'combat'>): Promise<void> {
  const actors = new Set([...combat.combatants].map(({ actor }) => actor as ActorDocument | null));
  await Promise.all(
    [...actors].map(async (actor) => {
      const stance = actor && stanceOf(actor);
      if (!actor || !stance) return;
      await trigger(
        { rule: 'stance.combatEnd', actor: actor.uuid, combat: combat.id, data: { stance } },
        translate('CES.Events.StanceDue', { name: actor.name }),
      );
    }),
  );
}

export function registerStanceEnd(): void {
  registerRule('stance.combatEnd', { applies: holds, play });
}
