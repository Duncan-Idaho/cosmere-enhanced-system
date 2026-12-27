// Règle `surprised.turnEnd` : Surprised finit à la fin du tour du personnage, s'il l'avait au début de ce tour. Un
// Surprised qui porte sa propre fin (durée d'un talent) finit à sa durée, pas ici (#73).
import type { StateChange } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { endsByItself } from '../../states/expiry';
import { actorOf, generation, translate } from '../environment';
import { readDuration, readStart } from '../read';
import { registerRule, trigger } from '../rules';
import type { StepContext } from '../turns';
import type { ActorDocument, EffectDocument } from '../types';
import { write } from '../write';

const RULE = 'surprised.turnEnd';
const STATUS = 'surprised';
/** Drapeau du combattant : les effets Surprised que le personnage portait au début de son tour en cours. Interne. */
const FLAG = 'surprisedAtTurnStart';

/** Les effets Surprised posés sur le personnage lui-même : celui d'un objet ne se retire pas. */
const direct = (actor: ActorDocument) =>
  [...actor.effects].filter((effect) => effect.active && effect.statuses.has(STATUS));

/** Sa durée le finira : la règle générale le laisse. */
const timed = (effect: EffectDocument, { event }: StepContext): boolean =>
  endsByItself(
    { duration: readDuration(effect), start: readStart(effect) },
    generation() >= 14,
    event,
  );

/** Un autre Surprised, d'un talent ou d'un objet, reste quand ceux-là partent : le texte ne dit pas l'état fini. */
const othersRemain = (actor: ActorDocument, ids: string[]): boolean =>
  [...actor.allApplicableEffects()].some(
    (effect) => effect.active && effect.statuses.has(STATUS) && !ids.includes(effect.id),
  );

const text = (key: 'Due' | 'Done', name: string, partial: boolean): string =>
  translate(`CES.Rules.surprised.turnEnd.${key}${partial ? 'Partial' : ''}`, { actor: name });

const noted = ({ combatant }: StepContext): string[] => {
  const ids = combatant?.flags[MODULE_ID]?.[FLAG];
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
};

/** Rien à écrire sur le combattant d'une rencontre supprimée : la note part avec elle. */
const note = async ({ combat, combatant }: StepContext, ids: string[]) => {
  if (!game.combats!.get(combat.id)?.combatants.get(combatant!.id)) return;
  await combatant!.update({ flags: { [MODULE_ID]: { [FLAG]: ids } } }, { turnEvents: false });
};

/** Début du tour : ce que le personnage porte déjà. Une durée propre se juge à la fin du tour : elle a pu changer. */
export async function noteSurprised(context: StepContext): Promise<void> {
  if (!context.combatant || !context.actor) return;
  const ids = direct(context.actor).map(({ id }) => id);
  if (ids.length || noted(context).length) await note(context, ids);
}

/** Fin du tour : ce qui était là à son début, et l'est encore. Un Surprised reçu pendant le tour reste. */
export async function endSurprised(context: StepContext): Promise<void> {
  const { combatant, actor, event } = context;
  const ids = noted(context);
  if (!combatant || !actor || !ids.length) return;
  await note(context, []);
  const effects = direct(actor)
    .filter((effect) => ids.includes(effect.id) && !timed(effect, context))
    .map(({ id }) => id);
  if (!effects.length) return;
  await trigger(
    {
      rule: RULE,
      actor: actor.uuid,
      combat: event.combat,
      combatant: combatant.id,
      data: { effects },
    },
    text('Due', combatant.name, othersRemain(actor, effects)),
  );
}

const present = (actor: ActorDocument, ids: unknown) =>
  direct(actor).filter(({ id }) => Array.isArray(ids) && ids.includes(id));

export function registerSurprised(): void {
  registerRule(RULE, {
    applies: ({ actor, data }) => present(actorOf(actor), data.effects).length > 0,
    async play({ actor: uuid, data }) {
      const actor = actorOf(uuid);
      const effects = present(actor, data.effects);
      const partial = othersRemain(
        actor,
        effects.map(({ id }) => id),
      );
      const label = text('Done', actor.name, partial);
      const changes: StateChange[] = [];
      for (const effect of effects) {
        const result = await write({
          type: 'remove',
          actor: uuid,
          target: effect.uuid,
          options: { reason: { rule: RULE, label } },
        });
        if (result.ok) changes.push(result.change);
      }
      return changes.length ? { label, changes } : null;
    },
  });
}
