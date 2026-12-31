// Règle `afflicted.turnEnd` : chaque effet Afflicted fait ses dégâts à la fin du tour du personnage, par les cartes du
// système (le jet, puis les dégâts subis avec leur annulation).
import { bossActs } from '../../rules/boss';
import { choice } from '../../settings/choices';
import { actorOf, resolve, translate } from '../environment';
import { readInstance, summarize } from '../read';
import { registerRule, trigger } from '../rules';
import { collectMessages, systemRoll } from '../system-roll';
import type { StepContext } from '../turns';
import type { ActorDocument, EffectDocument } from '../types';

const RULE = 'afflicted.turnEnd';
const STATUS = 'afflicted';

/** Fin du tour : une règle par effet, ceux des objets compris. */
export async function afflictedAtTurnEnd({ event, actor, combatant }: StepContext): Promise<void> {
  if (!actor || !combatant) return;
  if (event.boss && !bossActs(event.speed, choice('afflictedBossTurns'))) return;
  for (const instance of summarize(actor, STATUS).instances) {
    if (!instance.active) continue;
    await trigger(
      {
        rule: RULE,
        actor: actor.uuid,
        combat: event.combat,
        combatant: combatant.id,
        data: { effect: instance.effect, ...instance.value },
      },
      translate('CES.Rules.afflicted.turnEnd.Due', {
        actor: combatant.name,
        effect: instance.label,
      }),
    );
  }
}

/** L'effet visé, s'il agit encore sur ce personnage. */
function afflicting(actor: ActorDocument, uuid: unknown): EffectDocument | null {
  if (typeof uuid !== 'string') return null;
  const effect = resolve(uuid) as unknown as EffectDocument | null;
  const applies = [...actor.allApplicableEffects()].some((applied) => applied.uuid === uuid);
  return effect && applies && effect.active && effect.statuses.has(STATUS) ? effect : null;
}

export function registerAfflicted(): void {
  registerRule(RULE, {
    applies: ({ actor, data }) => afflicting(actorOf(actor), data.effect) !== null,
    async play({ actor: uuid, data }) {
      const actor = actorOf(uuid);
      const effect = afflicting(actor, data.effect)!;
      // La valeur d'aujourd'hui : le montant a pu être corrigé depuis le déclenchement.
      const { formula, damageType } = readInstance(effect, STATUS).value as {
        formula: string;
        damageType: string;
      };
      const names = { actor: actor.name, effect: effect.name };
      const roll = systemRoll(formula, actor.getRollData(), damageType);
      if (!roll) {
        return { label: translate('CES.Rules.afflicted.turnEnd.Unknown', names), due: true };
      }
      const messages = await collectMessages(async () => {
        await roll.show(actor);
        await actor.applyDamage([{ amount: roll.total(), type: damageType }]);
      });
      return { label: translate('CES.Rules.afflicted.turnEnd.Done', names), messages };
    },
  });
}
