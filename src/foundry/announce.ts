// Annoncer chaque changement d'état, chez tous les clients et quelle que soit sa voie : le socle garde un relevé des
// états de chaque personnage et le compare après chaque écriture d'effet ou d'objet.
import type { Reason, StateChange, UndoToken } from '../api/types';
import { MODULE_ID } from '../constants';
import { diffStates, type Snapshot, snapshotOf, type StateDifference } from '../states/diff';
import { durationNote } from './describe';
import { generation, hooks, logError } from './environment';
import {
  affectedActor,
  holder,
  readDuration,
  readInstance,
  readOrigin,
  readStart,
  statusesOf,
} from './read';
import type { ActorDocument, EffectDocument, ItemDocument } from './types';

/** Ce qui voyage avec une écriture du socle, dans les options de l'opération. */
export interface Operation {
  reason: Reason;
  /** L'écriture, pour que son auteur retrouve les changements qu'elle a faits. */
  id: string;
  /** Le retrait d'Unconscious qui rend 1 de santé : son annulation la reprend. */
  regains?: boolean;
}

export const operationOptions = (operation: Operation) => ({ [MODULE_ID]: operation });

interface Watched {
  snapshot: Snapshot;
  /** Les effets du relevé : un effet supprimé garde ses données, qui servent à le remettre. */
  effects: Map<string, EffectDocument>;
}

/** Par UUID : un acteur de jeton peut être reconstruit, son relevé reste. */
const watched = new Map<string, Watched>();

function watch(actor: ActorDocument): Watched {
  const effects = [...actor.allApplicableEffects()];
  return {
    snapshot: snapshotOf(
      effects.flatMap((effect) => statusesOf(effect).map((status) => readInstance(effect, status))),
    ),
    effects: new Map(effects.map((effect) => [effect.uuid, effect])),
  };
}

/** Le premier relevé, à la préparation du personnage : ce qu'il avait déjà n'est pas annoncé. */
export function startWatching(actor: ActorDocument): void {
  // L'acteur d'un jeton pas encore enregistré (V14) a un id mais pas d'UUID : rien à relever.
  if (!actor.uuid || (game.ready && watched.has(actor.uuid))) return;
  watched.set(actor.uuid, watch(actor));
}

/** Marque, dans un jeton d'annulation, d'une santé rendue avec l'état retiré (write.ts). */
export const REGAINED = 'cesRegained';

function undoOf(
  actor: ActorDocument,
  { change, status, before, after }: StateDifference,
  effects: Watched['effects'],
  over: boolean,
  regains: boolean,
): UndoToken | null {
  const effect = before?.removable ? effects.get(before.effect) : undefined;
  if (!before || !effect) return null;
  const token = (data: Record<string, unknown>): UndoToken => ({
    type: 'restoreState',
    actor: actor.uuid,
    effect: regains && status === 'unconscious' ? { ...data, [REGAINED]: true } : data,
  });
  if (change === 'level' && after && after.level < before.level) {
    return token({ _id: effect.id, statuses: [status], system: { stacks: before.level } });
  }
  if (change !== 'removed') return null;
  const current = actor.effects.get(effect.id);
  // L'effet est toujours là quand il portait d'autres états : seul celui-ci est à remettre.
  if (current) return token({ _id: effect.id, statuses: [status] });
  // Remis après la fin de sa durée, l'état finirait de nouveau aussitôt : il reste, jusqu'à ce qu'on le retire.
  return token(over ? withoutEnd(effect) : effect.toObject());
}

/** Ses données sans durée, ni la phrase du socle qui la disait. */
function withoutEnd(effect: EffectDocument): Record<string, unknown> {
  const data = effect.toObject();
  if (data.description === durationNote(readDuration(effect), readStart(effect))) {
    data.description = '';
  }
  if (generation() < 14) {
    const flags = data.flags as Record<string, Record<string, unknown>>;
    const own = { ...flags[MODULE_ID] };
    delete own.duration;
    delete own.start;
    delete own.phase;
    return { ...data, flags: { ...flags, [MODULE_ID]: own } };
  }
  return { ...data, duration: { value: null, units: 'seconds', expiry: null } };
}

/** Les écritures du socle en cours chez ce client : leurs changements. */
const collected = new Map<string, StateChange[]>();

/** Joue une écriture et rend les changements d'état qu'elle a annoncés. */
export async function collectChanges(
  reason: Reason,
  write: (options: object) => Promise<unknown>,
  regains = false,
): Promise<StateChange[]> {
  const id = foundry.utils.randomID();
  const changes: StateChange[] = [];
  collected.set(id, changes);
  try {
    await write(operationOptions({ reason, id, ...(regains ? { regains } : {}) }));
  } finally {
    collected.delete(id);
  }
  return changes;
}

function announce(actor: ActorDocument, options: object, user: string, item?: string): void {
  const old = watched.get(actor.uuid);
  const current = watch(actor);
  watched.set(actor.uuid, current);
  if (!old) return;
  const operation = (options as Record<string, Operation | undefined>)[MODULE_ID];
  const reason: Reason = operation?.reason ?? { rule: 'manual', ...(item ? { item } : {}) };
  for (const difference of diffStates(old.snapshot, current.snapshot)) {
    const { before } = difference;
    const effect = before && old.effects.get(before.effect);
    const change: StateChange = {
      ...difference,
      // Le premier relevé date du chargement, quand la source n'était peut-être pas encore là.
      before: before && { ...before, origin: effect ? readOrigin(effect) : before.origin },
      actor: actor.uuid,
      reason,
      user,
      undo: undoOf(
        actor,
        difference,
        old.effects,
        reason.rule === 'duration',
        !!operation?.regains,
      ),
    };
    if (operation) collected.get(operation.id)?.push(change);
    hooks().callAll(`${MODULE_ID}.stateChange`, change);
  }
}

function changed(actor: ActorDocument | null, options: object, user: string, item?: string): void {
  if (!actor?.uuid) return;
  try {
    announce(actor, options, user, item);
    if (actor.isToken) return;
    // Les jetons non liés héritent des effets de leur acteur ; Foundry les met à jour juste après ce hook.
    queueMicrotask(() => {
      for (const token of actor.getDependentTokens({ linked: false })) {
        const heir = token.actor;
        if (heir && watched.has(heir.uuid)) announce(heir, options, user, item);
      }
    });
  } catch (error) {
    logError(`states of ${actor.name}`, error);
  }
}

export function watchStates(): void {
  const { on } = hooks();
  on('createActiveEffect', (effect: EffectDocument, options: object, user: string) =>
    changed(affectedActor(effect), options, user),
  );
  on('deleteActiveEffect', (effect: EffectDocument, options: object, user: string) =>
    changed(affectedActor(effect), options, user),
  );
  // Un effet d'objet qui cesse d'être transféré ne vise plus le personnage, mais l'a changé.
  on('updateActiveEffect', (effect: EffectDocument, _data: object, options: object, user: string) =>
    changed(effect.parent && ownerOf(effect.parent), options, user),
  );
  on('createItem', (item: ItemDocument, options: object, user: string) =>
    changed(holder(item), options, user, item.uuid),
  );
  on('updateItem', (item: ItemDocument, _data: object, options: object, user: string) =>
    changed(holder(item), options, user, item.uuid),
  );
  on('deleteItem', (item: ItemDocument, options: object, user: string) =>
    changed(holder(item), options, user, item.uuid),
  );
  on('deleteActor', (actor: ActorDocument) => watched.delete(actor.uuid));
  on('deleteToken', (token: { uuid: string }) => {
    for (const uuid of watched.keys()) {
      if (uuid.startsWith(`${token.uuid}.`)) watched.delete(uuid);
    }
  });
}

const ownerOf = (parent: ActorDocument | ItemDocument): ActorDocument | null =>
  parent.documentName === 'Actor' ? parent : holder(parent);
