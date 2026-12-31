// Ce qui n'est pas une action (un talent) : `actor.useItem` du système en publie la description sans émettre
// `cosmere-rpg.useItem`. On enveloppe la méthode, chez qui l'utilise, sans rien écrire sur l'objet.
import { logError } from '../foundry/environment';
import type { ActorDocument, ItemDocument } from '../foundry/types';

type Used = ItemDocument & { isAction?(): boolean };
export type User = {
  useItem(this: ActorDocument, item: Used, ...rest: unknown[]): Promise<unknown>;
};

/** `after` suit un usage réussi de ce qui n'est pas une action ; une action s'annonce déjà elle-même. */
export function afterNonActionUse(
  prototype: User,
  after: (actor: ActorDocument, item: ItemDocument) => void,
): void {
  const useItem = prototype.useItem;
  prototype.useItem = async function (this: ActorDocument, item: Used, ...rest: unknown[]) {
    const result = await useItem.call(this, item, ...rest);
    if (!item.isAction?.()) {
      try {
        after(this, item);
      } catch (error) {
        logError(`use of ${item.name}`, error);
      }
    }
    return result;
  };
}
