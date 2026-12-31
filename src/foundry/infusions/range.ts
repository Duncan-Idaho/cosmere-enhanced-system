// À quelle distance de son auteur est une infusion, et ce que le MJ permet hors de portée.
import type {
  ActionRule,
  Infusion,
  InfusionGesture,
  InfusionRange,
  InfusionReach,
} from '../../api/types';
import { MODULE_ID } from '../../constants';
import { rangeOf } from '../../infusions/data';
import { infusionReach } from '../../infusions/terms';
import { catalogApi } from '../catalog';
import { resolve, translate } from '../environment';
import { boxOf, distanceBetween, tokenOf } from '../positions';
import { squares } from '../../positions/geometry';
import { holder } from '../read';
import type { ActorDocument, ItemDocument } from '../types';
import { childrenOf } from './read';
import { regionAt, regionBox } from './region';
import { tileAt, tileBox } from './tile';

const BLOCK = 'infusionsInReach';
const ILLUSIONS = 'illusionRecovery';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.infusionsInReach': boolean;
    'cosmere-enhanced-system.illusionRecovery': 'bond' | 'reach';
  }
}

/** De l'auteur à la région ou à la tuile qui dit où est le lieu ; `null` : il n'est pas sur sa scène. */
function distanceToPlace(author: ActorDocument, { zone, tile }: Infusion): number | null {
  const region = regionAt(zone);
  const picture = tileAt(tile);
  const scene = (region ?? picture)?.parent;
  const from = scene && tokenOf(author.uuid);
  if (!from || from.parent !== (scene as unknown)) return null;
  const to = region ? regionBox(region) : tileBox(picture!);
  return squares(boxOf(from), to) * scene.grid.distance;
}

/** En pieds ; `null` : un lieu absent de la carte, ou un jeton absent de la scène. */
function distanceTo(author: ActorDocument, infusion: Infusion): number | null {
  const { carrier, target } = infusion;
  if (target === 'location') return distanceToPlace(author, infusion);
  const found = resolve(carrier.uuid) as unknown as ActorDocument | ItemDocument | null;
  const bearer = found?.documentName === 'Item' ? holder(found) : found;
  if (!bearer) return null;
  // Sur lui, ou dans son inventaire.
  if (bearer.uuid === author.uuid) return 0;
  const [from, to] = [tokenOf(author.uuid), tokenOf(bearer.uuid)];
  const distance = from && to ? distanceBetween(from, to) : Infinity;
  return Number.isFinite(distance) ? distance : null;
}

const talentsOf = (author: ActorDocument): InfusionReach[] =>
  [...author.items].flatMap(
    (item) => (catalogApi.find(item as never) as ActionRule | null)?.infusionReach ?? [],
  );

function measure(author: ActorDocument, infusion: Infusion, gesture: InfusionGesture) {
  const distance = distanceTo(author, infusion);
  const bonded = gesture === 'reinfuse' || game.settings!.get(MODULE_ID, ILLUSIONS) === 'bond';
  return {
    distance,
    range: rangeOf(distance, infusionReach(infusion.surge, talentsOf(author), bonded)),
  };
}

const forbids = (range: string) => range === 'out' && game.settings!.get(MODULE_ID, BLOCK);

/** La distance, et si elle interdit de réinfuser ou de reprendre. */
export function reachOf(
  author: ActorDocument,
  infusion: Infusion,
  gesture: InfusionGesture,
): InfusionRange {
  const { distance, range } = measure(author, infusion, gesture);
  return { distance, blocked: forbids(range) };
}

/** La même, avec la distance en clair. */
export function rangeTo(
  author: ActorDocument,
  infusion: Infusion,
  gesture: InfusionGesture,
): { label: string; blocked: boolean } {
  const { distance, range } = measure(author, infusion, gesture);
  return {
    label: translate(`CES.Infusions.Range.${range}`, { distance: String(distance ?? '') }),
    blocked: forbids(range),
  };
}

const RANGES = ['in', 'unknown', 'out'];

/** D'une infusion partagée, la cible que l'auteur touche le mieux : agir sur l'une agit sur toutes. */
export function closest(
  author: ActorDocument,
  infusion: Infusion,
  gesture: InfusionGesture,
): Infusion {
  const others = childrenOf(infusion);
  if (!others.length) return infusion;
  const [best] = [infusion, ...others]
    .map((each) => ({ each, ...measure(author, each, gesture) }))
    .sort(
      (a, b) =>
        RANGES.indexOf(a.range) - RANGES.indexOf(b.range) || (a.distance ?? 0) - (b.distance ?? 0),
    );
  return best!.each;
}

export function registerInfusionRange(): void {
  game.settings!.register(MODULE_ID, BLOCK, {
    name: 'CES.Infusions.InReach.Name',
    hint: 'CES.Infusions.InReach.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  game.settings!.register(MODULE_ID, ILLUSIONS, {
    name: 'CES.Infusions.IllusionRecovery.Name',
    hint: 'CES.Infusions.IllusionRecovery.Hint',
    scope: 'world',
    config: true,
    type: String,
    choices: {
      bond: 'CES.Infusions.IllusionRecovery.bond',
      reach: 'CES.Infusions.IllusionRecovery.reach',
    },
    default: 'bond',
  });
}
