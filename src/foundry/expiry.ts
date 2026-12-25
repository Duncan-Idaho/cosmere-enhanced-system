// Faire finir les états sur un événement : ceux de Foundry (tour, round, rencontre) comme ceux du socle (repos,
// déplacement ou attaque). Le socle choisit les effets dans les deux générations, pour que la raison voyage avec
// l'écriture. Un état posé sur le personnage est retiré ; en V14, les autres effets restent, marqués expirés, comme
// Foundry le fait (`CONFIG.ActiveEffect.expiryAction`). L'effet d'un objet n'est jamais supprimé.
import type { ExpiryEvent, Reason, StateChange } from '../api/types';
import { MODULE_ID } from '../constants';
import { expiresOn, overdue, reachedAt } from '../states/expiry';
import { collectChanges } from './announce';
import { config, generation, translate } from './environment';
import { affectedActor, readDuration, readStart, statusesOf } from './read';
import type { ActorDocument, CombatantDocument, EffectDocument, ItemDocument } from './types';

export interface ExpiryContext {
  /** La rencontre de l'événement, pour les événements de tour, de round et de rencontre. */
  combat?: {
    id: string | null;
    combatants: Iterable<
      { id: string | null; actor: { uuid: string } | null } & Pick<CombatantDocument, 'roundJoined'>
    >;
  } | null;
  /** Pour `turnStart` et `turnEnd` : le combattant dont le tour commence ou finit. */
  combatant?: string | null;
  /** Le round de l'événement. */
  round?: number;
  /** Pourquoi : par défaut, « durée finie ». */
  reason?: Reason;
}

const over = (): Reason => ({ rule: 'duration', label: translate('CES.Duration.Over') });

/** V14 : Foundry a calculé ce qui reste d'une durée comptée. V13 : seule une durée sans compte finit d'elle-même. */
function reached(effect: EffectDocument): boolean {
  if (generation() < 14) return readDuration(effect).value === null;
  const { remaining, expired } = effect.duration ?? {};
  if (expired) return false;
  return remaining === undefined || remaining <= 0 || !Number.isFinite(remaining);
}

/**
 * À l'expiration en V14, retirer l'effet plutôt que le garder marqué ? Oui pour un état et pour ce que le socle a posé.
 * L'option retenue par défaut dans l'issue #44 : pour la changer, tout est ici.
 */
function removed(effect: EffectDocument): boolean {
  if (effect.parent?.documentName !== 'Actor') return false;
  if (generation() < 14 || config().ActiveEffect.expiryAction === 'delete') return true;
  const { rule, applied } = effect.flags[MODULE_ID] ?? {};
  return statusesOf(effect).length > 0 || !!rule || !!applied;
}

/** Les effets en train de finir : Foundry et une étape de tour peuvent désigner le même. */
const ending = new Set<string>();

/** Fait finir ces effets ; rend les changements d'état annoncés. */
export async function finish(
  effects: Iterable<EffectDocument>,
  reason: Reason = over(),
): Promise<StateChange[]> {
  const byParent = new Map<ActorDocument | ItemDocument, EffectDocument[]>();
  for (const effect of new Set(effects)) {
    const { parent } = effect;
    if (!parent || ending.has(effect.uuid)) continue;
    // Retiré entre-temps par une règle de la même étape.
    if (![...(parent.effects ?? [])].includes(effect)) continue;
    byParent.set(parent, [...(byParent.get(parent) ?? []), effect]);
  }
  const changes: StateChange[] = [];
  const taken = [...byParent.values()].flat().map(({ uuid }) => uuid);
  for (const uuid of taken) ending.add(uuid);
  try {
    for (const [parent, list] of byParent) {
      const deleted = list.filter(removed).map(({ id }) => id);
      const marked = list
        .filter((effect) => !removed(effect))
        .map(({ id }) => ({ _id: id, duration: { expired: true } }));
      changes.push(
        ...(await collectChanges(reason, async (operation) => {
          if (marked.length) {
            await parent.updateEmbeddedDocuments('ActiveEffect', marked, operation);
          }
          if (deleted.length) {
            await parent.deleteEmbeddedDocuments('ActiveEffect', deleted, operation);
          }
        })),
      );
    }
  } finally {
    for (const uuid of taken) ending.delete(uuid);
  }
  return changes;
}

/**
 * Les effets de ces personnages que l'événement finit. `others` (V14) : d'autres effets suivis par Foundry, portés par un
 * objet ou par un personnage hors de la rencontre.
 */
function due(
  actors: Iterable<ActorDocument>,
  event: ExpiryEvent,
  { combat, combatant = null, round }: ExpiryContext,
  others: Iterable<EffectDocument> = [],
): EffectDocument[] {
  const candidates = new Set([
    ...[...new Set(actors)].flatMap(({ effects }) => [...effects]),
    ...others,
  ]);
  return [...candidates].filter((effect) => {
    if (!effect.active) return false;
    const actor = affectedActor(effect)?.uuid;
    const seats = [...(combat?.combatants ?? [])].filter((seat) => seat.actor?.uuid === actor);
    const moment = {
      combat: combat?.id ?? null,
      combatant,
      bearer: seats.flatMap(({ id }) => (id ? [id] : [])),
      round: round ?? null,
      joined: seats[0]?.roundJoined ?? null,
    };
    const expirable = {
      duration: readDuration(effect),
      start: readStart(effect),
      reached: reached(effect),
      statusless: effect.statuses.size === 0,
    };
    if (generation() < 14) return expiresOn(expirable, event, moment);
    const { duration, start } = expirable;
    expirable.reached = reachedAt(duration, start, moment, expirable.reached);
    return expiresOn(expirable, event, moment) || overdue(expirable, event, moment);
  });
}

/**
 * Fait finir, sur ces personnages, les effets dont la durée nomme cet événement. L'effet d'un objet n'est jamais
 * touché. À appeler chez un seul client, qui a le droit d'écrire. Rend les changements d'état annoncés.
 */
export const expire = (
  actors: Iterable<ActorDocument>,
  event: ExpiryEvent,
  context: ExpiryContext = {},
): Promise<StateChange[]> => finish(due(actors, event, context), context.reason);

/** Une étape d'une rencontre, chez le MJ actif : ses combattants, et en V14 tout effet que Foundry suit pour elle. */
export function expireInCombat(
  event: ExpiryEvent,
  context: ExpiryContext & { combat: NonNullable<ExpiryContext['combat']> },
): Promise<StateChange[]> {
  const { combat } = context;
  const actors = [...combat.combatants].flatMap(({ actor }) =>
    actor ? [actor as ActorDocument] : [],
  );
  const uuids = new Set(actors.map(({ uuid }) => uuid));
  const tracked = config().ActiveEffect.documentClass.registry ?? [];
  const others = [...tracked].filter((effect) => {
    const actor = affectedActor(effect);
    return actor && (uuids.has(actor.uuid) || readStart(effect).combat === combat.id);
  });
  return finish(due(actors, event, context, others));
}
