// Santé à 0 : Unconscious et Prone ; au retour au-dessus de 0, Unconscious s'en va. Et le retour à la vie d'un mort.
import type { RuleRequest, StateChange, StatusId } from '../api/types';
import { canFall, crossing } from '../rules/recovery';
import { collectChanges } from './announce';
import { actorOf, hooks, translate, isAuthor } from './environment';
import { createdFor } from './infusions/created';
import { healthOf, summarize } from './read';
import { registerRule, trigger } from './rules';
import type { ActorDocument } from './types';
import { write } from './write';

const FALL: readonly StatusId[] = ['unconscious', 'prone'];

/** La santé d'avant, par personnage, dans les options de l'écriture : elles arrivent chez tous les clients. */
interface HealthOptions {
  cesHealth?: Record<string, number>;
}

const missing = (actor: ActorDocument) =>
  FALL.filter(
    (status) => !summarize(actor, status).active && !actor.system.immunities?.condition?.[status],
  );

const reasonOf = ({ rule }: RuleRequest) => ({ rule, label: translate(`CES.Rules.${rule}.Name`) });

interface Combatant {
  actor: { uuid: string } | null;
  defeated: boolean;
  update(data: object): Promise<unknown>;
}

/** Ses combattants, dans toutes les rencontres : deux pour un boss d'Advanced Encounters. */
const combatantsOf = (actor: ActorDocument): Combatant[] =>
  [...(game.combats as unknown as Iterable<{ combatants: Iterable<Combatant> }>)]
    .flatMap(({ combatants }) => [...combatants])
    .filter((combatant) => combatant.actor?.uuid === actor.uuid);

/** Dead quitte le personnage ; celui de la blessure mortelle, qui reste sur la fiche, est seulement désactivé. */
async function revive(request: RuleRequest): Promise<StateChange[]> {
  const actor = actorOf(request.actor);
  const changes: StateChange[] = [];
  const reason = reasonOf(request);
  for (const effect of [...actor.effects].filter(({ statuses }) => statuses.has('dead'))) {
    const options = { reason };
    const result = await write({ type: 'remove', actor: actor.uuid, target: effect.uuid, options });
    if (result.ok) changes.push(result.change);
  }
  const carried = [...actor.allApplicableEffects()].filter(
    (effect) =>
      effect.active && effect.statuses.has('dead') && effect.parent?.documentName === 'Item',
  );
  for (const effect of carried) {
    const item = effect.parent!.uuid;
    changes.push(
      ...(await collectChanges({ ...reason, item }, (operation) =>
        effect.update({ disabled: true }, operation),
      )),
    );
  }
  for (const combatant of combatantsOf(actor)) {
    // Advanced Encounters recopie la mise à jour sur le combattant lié.
    if (combatant.defeated) await combatant.update({ defeated: false });
  }
  return changes;
}

export function registerHealth(): void {
  registerRule('health.zero', {
    applies: ({ actor }) => healthOf(actorOf(actor)) <= 0 && missing(actorOf(actor)).length > 0,
    async play(request) {
      const actor = actorOf(request.actor);
      const changes: StateChange[] = [];
      for (const status of missing(actor)) {
        const options = { reason: reasonOf(request) };
        const result = await write({ type: 'apply', actor: actor.uuid, status, options });
        if (result.ok) changes.push(result.change);
      }
      if (!changes.length) return null;
      return { label: translate('CES.Done.fallen', { name: actor.name }), changes };
    },
  });
  registerRule('health.recover', {
    applies: ({ actor }) =>
      healthOf(actorOf(actor)) > 0 && summarize(actorOf(actor), 'unconscious').active,
    async play(request) {
      const { name, uuid } = actorOf(request.actor);
      // Prone reste : se relever est un geste du personnage.
      const options = { reason: reasonOf(request) };
      const result = await write({ type: 'remove', actor: uuid, target: 'unconscious', options });
      if (!result.ok) return null;
      return { label: translate('CES.Done.recovered', { name }), changes: [result.change] };
    },
  });
  registerRule('life.return', {
    applies: ({ actor }) => summarize(actorOf(actor), 'dead').active,
    async play(request) {
      const changes = await revive(request);
      const { name } = actorOf(request.actor);
      return changes.length ? { label: translate('CES.Done.revived', { name }), changes } : null;
    },
  });

  const { on } = hooks();
  on('preUpdateActor', (actor: ActorDocument, _data: object, options: HealthOptions) => {
    // Un même lot d'options peut servir à plusieurs personnages.
    // Un jeton créé par une infusion ne tombe pas : il se brise (infusions/tokens.ts).
    if (canFall(actor.type) && !createdFor(actor))
      (options.cesHealth ??= {})[actor.uuid] = healthOf(actor);
  });
  on('updateActor', (actor: ActorDocument, _data: object, options: HealthOptions, user: string) => {
    const before = options.cesHealth?.[actor.uuid];
    if (before === undefined || !isAuthor(user)) return;
    const crossed = crossing(before, healthOf(actor));
    if (!crossed) return;
    const rule = crossed === 'fall' ? 'health.zero' : 'health.recover';
    const key = crossed === 'fall' ? 'fallen' : 'recovered';
    const label = translate(`CES.Due.${key}`, { name: actor.name });
    void trigger({ rule, actor: actor.uuid, data: {} }, label);
  });
}
