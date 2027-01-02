// Ce que les greffes ne disent pas à tous : le nom d'un PNJ, ce qui trahirait une illusion.
import type { Infusion } from '../api/types';
import { createdFor } from '../foundry/infusions/created';
import { actorAt, hostActor, readInfusion } from '../foundry/infusions/read';
import type { ActorDocument, EffectDocument } from '../foundry/types';

/** Ce que la fiche du système (3.2) cache à qui n'a qu'un droit limité ne se dit pas non plus ici. */
export const observes = (actor: ActorDocument | null | undefined): boolean =>
  !!(
    actor as unknown as { testUserPermission?(user: unknown, level: string): boolean } | null
  )?.testUserPermission?.(game.user, 'OBSERVER');

/** Le nom d'un PNJ que ce joueur n'a pas le droit de voir ne lui est pas dit. */
export function isKnown(actor: ActorDocument): boolean {
  const { testUserPermission } = actor as unknown as {
    testUserPermission(user: unknown, level: string): boolean;
  };
  return (
    game.user!.isGM ||
    !!actor.hasPlayerOwner ||
    testUserPermission.call(actor, game.user, 'LIMITED')
  );
}

/** Rien ne trahit une illusion : l'infusion d'un jeton créé pour elle n'est vue que de qui le possède. */
export function isHidden(effect: EffectDocument): boolean {
  const host = readInfusion(effect) && hostActor(effect);
  return !!host && !!createdFor(host) && !host.isOwner;
}

/** L'auteur, pour qui a le droit de le connaître ; disparu, il n'est plus connu que du MJ. */
export function authorName({ author, orphan }: Infusion): string | null {
  const actor = actorAt(author);
  if (actor) return isKnown(actor) ? actor.name : null;
  return game.user!.isGM ? (orphan?.name ?? null) : null;
}

/** L'onglet « Infusion » de cet effet, pour qui peut lire la fiche de son porteur. */
export const readable = (effect: EffectDocument): boolean =>
  game.user!.isGM || (observes(hostActor(effect)) && !isHidden(effect));
