// À quelle distance de son auteur est une infusion, et ce que le MJ permet hors de portée.
import type { Infusion } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { rangeOf } from '../../infusions/data';
import { infusionReach } from '../../infusions/terms';
import { resolve, translate } from '../environment';
import { distanceBetween, tokenOf } from '../positions';
import { holder } from '../read';
import type { ActorDocument, ItemDocument } from '../types';

const BLOCK = 'infusionsInReach';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.infusionsInReach': boolean;
  }
}

/** En pieds ; `null` : un lieu, ou un jeton absent de la scène. */
function distanceTo(author: ActorDocument, { carrier, target }: Infusion): number | null {
  if (target === 'location') return null;
  const found = resolve(carrier.uuid) as unknown as ActorDocument | ItemDocument | null;
  const bearer = found?.documentName === 'Item' ? holder(found) : found;
  if (!bearer) return null;
  // Sur lui, ou dans son inventaire.
  if (bearer.uuid === author.uuid) return 0;
  const [from, to] = [tokenOf(author.uuid), tokenOf(bearer.uuid)];
  const distance = from && to ? distanceBetween(from, to) : Infinity;
  return Number.isFinite(distance) ? distance : null;
}

/** La distance en clair, et si elle interdit de réinfuser ou de reprendre. */
export function rangeTo(
  author: ActorDocument,
  infusion: Infusion,
): { label: string; blocked: boolean } {
  const distance = distanceTo(author, infusion);
  const range = rangeOf(distance, infusionReach(infusion.surge));
  return {
    label: translate(`CES.Infusions.Range.${range}`, { distance: String(distance ?? '') }),
    blocked: range === 'out' && game.settings!.get(MODULE_ID, BLOCK),
  };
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
}
