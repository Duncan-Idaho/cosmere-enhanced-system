// Quelle rencontre compte les rounds d'une infusion : celle de l'auteur ; à défaut, celle qui la comptait déjà ; à défaut,
// celle du porteur. Aucune : hors rencontre, rien ne se dépense.
import type { InfusionData } from '../../api/types';
import { placedAt } from '../../infusions/upkeep';
import { hasBegun, seatsOf } from '../start';
import type { CombatDocument } from '../types';

type Last = InfusionData['last'];

export function clockOf(
  author: string,
  carrier: string | undefined,
  last: Last,
): CombatDocument | null {
  const combats = [...(game.combats as unknown as Iterable<CombatDocument>)].filter(
    ({ started }) => started,
  );
  const seating = (actor: string | undefined) =>
    combats.filter((combat) => seatsOf(combat, actor).length > 0);
  const known = combats.find(({ id }) => id === last?.combat);
  const own = seating(author);
  if (known && own.includes(known)) return known;
  return own[0] ?? known ?? seating(carrier)[0] ?? null;
}

/** Ce qu'une infusion note à sa pose : le dernier round à ne plus compter. */
export function startOf(author: string, carrier: string): Last {
  const combat = clockOf(author, carrier, null);
  if (!combat) return null;
  const begun = seatsOf(combat, author).length ? hasBegun(combat, author) : null;
  return lastAt(combat.id, placedAt(combat.round, begun));
}

export const lastAt = (combat: string, round: number): NonNullable<Last> => ({
  combat,
  round,
  time: game.time!.worldTime,
});
