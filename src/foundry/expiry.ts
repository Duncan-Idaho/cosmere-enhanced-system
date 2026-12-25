// Faire finir les états sur un événement : ceux de Foundry (tour, round, rencontre) comme ceux du socle (repos,
// déplacement ou attaque). Le socle choisit les effets dans les deux générations, pour que la raison voyage avec
// l'écriture ; en V13 il supprime l'effet, en V14 il fait ce que Foundry ferait (`CONFIG.ActiveEffect.expiryAction`).
import type { ExpiryEvent, Reason, StateChange } from '../api/types';
import { expiresOn } from '../states/expiry';
import { collectChanges } from './announce';
import { config, generation, translate } from './environment';
import { readDuration, readStart } from './read';
import type { ActorDocument, EffectDocument } from './types';

export interface ExpiryContext {
  /** La rencontre de l'événement, pour les événements de tour, de round et de rencontre. */
  combat?: {
    id: string | null;
    combatants: Iterable<{ id: string | null; actor: { uuid: string } | null }>;
  } | null;
  /** Pour `turnStart` et `turnEnd` : le combattant dont le tour commence ou finit. */
  combatant?: string | null;
  /** Pourquoi : par défaut, « durée finie ». */
  reason?: Reason;
}

/** V14 : Foundry a calculé ce qui reste d'une durée comptée. V13 : seule une durée sans compte finit d'elle-même. */
function reached(effect: EffectDocument): boolean {
  if (generation() < 14) return readDuration(effect).value === null;
  const { remaining, expired } = effect.duration ?? {};
  if (expired) return false;
  return remaining === undefined || remaining <= 0 || !Number.isFinite(remaining);
}

/**
 * Fait finir, sur ces personnages, les effets dont la durée nomme cet événement. L'effet d'un objet n'est jamais
 * touché. À appeler chez un seul client, qui a le droit d'écrire (le MJ actif). Rend les changements d'état annoncés.
 */
export async function expire(
  actors: Iterable<ActorDocument>,
  event: ExpiryEvent,
  context: ExpiryContext = {},
): Promise<StateChange[]> {
  const reason = context.reason ?? { rule: 'duration', label: translate('CES.Duration.Over') };
  const marked = generation() >= 14 && config().ActiveEffect.expiryAction !== 'delete';
  const changes: StateChange[] = [];
  for (const actor of new Set(actors)) {
    const bearer = [...(context.combat?.combatants ?? [])]
      .filter((combatant) => combatant.actor?.uuid === actor.uuid)
      .flatMap(({ id }) => (id ? [id] : []));
    const ids = [...actor.effects]
      .filter(
        (effect) =>
          effect.active &&
          expiresOn(
            {
              duration: readDuration(effect),
              start: readStart(effect),
              reached: reached(effect),
              statusless: effect.statuses.size === 0,
            },
            event,
            { combat: context.combat?.id ?? null, combatant: context.combatant ?? null, bearer },
          ),
      )
      .map(({ id }) => id);
    if (!ids.length) continue;
    changes.push(
      ...(await collectChanges(reason, (operation) =>
        marked
          ? actor.updateEmbeddedDocuments(
              'ActiveEffect',
              ids.map((_id) => ({ _id, duration: { expired: true } })),
              operation,
            )
          : actor.deleteEmbeddedDocuments('ActiveEffect', ids, operation),
      )),
    );
  }
  return changes;
}
