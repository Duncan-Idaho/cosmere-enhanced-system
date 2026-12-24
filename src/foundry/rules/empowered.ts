// Règle `empowered.refill` : l'investiture d'un Empowered revient au maximum au début de la rencontre et de chacun de
// ses tours.
import { actorOf, translate } from '../environment';
import { registerRule, trigger } from '../rules';
import type { StepContext } from '../turns';
import type { ActorDocument } from '../types';

const RULE = 'empowered.refill';

/** Le maximum à écrire, si le personnage est Empowered et que son investiture n'est pas pleine. */
function missing(actor: ActorDocument): number | null {
  if (!actor.statuses.has('empowered')) return null;
  const investiture = actor.system.resources?.inv;
  const max = typeof investiture?.max === 'object' ? investiture.max.value : investiture?.max;
  const value = investiture?.value;
  return typeof max === 'number' && max > 0 && typeof value === 'number' && value < max
    ? max
    : null;
}

const refill = (actor: ActorDocument, name: string, combat: string, combatant?: string) =>
  missing(actor) === null
    ? null
    : trigger(
        { rule: RULE, actor: actor.uuid, combat, ...(combatant ? { combatant } : {}), data: {} },
        translate('CES.Rules.empowered.refill.Due', { actor: name }),
      );

export async function refillAtTurnStart({ event, actor, combatant }: StepContext): Promise<void> {
  if (actor && combatant) await refill(actor, combatant.name, event.combat, combatant.id);
}

/** Chaque personnage une fois, même avec deux combattants. */
export async function refillAtCombatStart({ event, combat }: StepContext): Promise<void> {
  const done = new Set<string>();
  for (const { actor, name } of combat.combatants) {
    if (!actor || done.has(actor.uuid)) continue;
    done.add(actor.uuid);
    await refill(actor, name, event.combat);
  }
}

export function registerEmpowered(): void {
  registerRule(RULE, {
    applies: ({ actor }) => missing(actorOf(actor)) !== null,
    async play({ actor: uuid }) {
      const actor = actorOf(uuid);
      const max = missing(actor);
      if (max === null) return null;
      await actor.update({ 'system.resources.inv.value': max });
      return { label: translate('CES.Rules.empowered.refill.Done', { actor: actor.name }) };
    },
  });
}
