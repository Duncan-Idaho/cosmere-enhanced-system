// Les places des jetons sur leur scène : distances, allonge, qui est à côté. Le calcul est dans `positions/geometry`.
import type { PositionsApi, Ref } from '../api/types';
import { MODULE_ID } from '../constants';
import { type Box, squares, writtenReach } from '../positions/geometry';
import { actorOf, config, resolve } from './environment';
import type { ActorDocument, ItemDocument, TokenDocument } from './types';

/** Une case, en pieds. */
const SQUARE = 5;

/** Le jeton que désigne une référence : lui-même, ou le premier jeton actif du personnage (celui qu'on contrôle). */
export function tokenOf(ref: Ref): TokenDocument | null {
  const found = resolve(ref) as unknown as TokenDocument | ActorDocument | null;
  if (found?.documentName === 'Token') return found;
  const tokens = actorOf(ref).getActiveTokens(false, true);
  return tokens.find(({ object }) => object?.controlled) ?? tokens[0] ?? null;
}

export function boxOf(token: TokenDocument): Box {
  const { size, distance } = token.parent!.grid;
  const { x, y, elevation, width, height } = { ...token, ...token._source } as TokenDocument;
  return { x: x / size, y: y / size, z: elevation / distance, width, height };
}

/** Distance en pieds, `Infinity` entre deux scènes. */
export function distanceBetween(a: TokenDocument, b: TokenDocument): number {
  if (a.parent !== b.parent || !a.parent) return Infinity;
  return squares(boxOf(a), boxOf(b)) * a.parent.grid.distance;
}

/** L'allonge en pieds d'une arme à allonge : la sienne en plus d'une case. */
const longReach = (weapon: ItemDocument) =>
  weapon.isTraitActive?.('reach') ? SQUARE + (weapon.system.attack?.range?.value ?? SQUARE) : null;

export function reachOf(actor: ActorDocument, item: ItemDocument | null): number {
  if (!item) {
    const long = [...actor.items].flatMap((weapon) =>
      weapon.system.equipped ? [longReach(weapon) ?? 0] : [],
    );
    return Math.max(SQUARE, ...long);
  }
  // La frappe d'une arme est rangée dans l'arme.
  const weapon = item.parent?.documentName === 'Item' ? item.parent : item;
  return longReach(weapon) ?? writtenReach(item.system.description?.value ?? '') ?? SQUARE;
}

const defeated = () =>
  (config() as unknown as { specialStatusEffects?: { DEFEATED?: string } }).specialStatusEffects
    ?.DEFEATED ?? 'dead';

/** Les autres jetons de la scène, visibles et debout, dont la disposition convient, à `feet` pieds au plus. */
function around(
  ref: Ref,
  feet: number,
  accepts: (self: number, other: number) => boolean,
): string[] {
  const self = tokenOf(ref);
  if (!self?.parent) return [];
  return [...self.parent.tokens]
    .filter(
      (other) =>
        other.uuid !== self.uuid &&
        !other.hidden &&
        other.actor &&
        !other.actor.statuses.has(defeated()) &&
        accepts(self.disposition, other.disposition) &&
        distanceBetween(self, other) <= feet,
    )
    .map((other) => other.uuid);
}

function itemOf(ref: Ref | null | undefined): ItemDocument | null {
  return ref ? (resolve(ref) as unknown as ItemDocument | null) : null;
}

export const positions: PositionsApi = {
  distance(a, b) {
    const [from, to] = [tokenOf(a), tokenOf(b)];
    if (!from || !to) throw new Error(`${MODULE_ID} | no token to measure from`);
    return distanceBetween(from, to);
  },
  reach: (actor, item) => reachOf(actorOf(actor), itemOf(item)),
  enemiesWithin: (token, feet = SQUARE) => around(token, feet, (a, b) => a * b === -1),
  alliesWithin: (token, feet = SQUARE) =>
    around(token, feet, (a, b) => a === b && Math.abs(a) === 1),
};
