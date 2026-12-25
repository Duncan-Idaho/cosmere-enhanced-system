// Une action est-elle permise à ce personnage : par ses états, puis par ce que l'action exige (docs/api.md, § 7).
import type { UsableAnswer } from '../api/types';
import { fingerprint } from '../catalog/fingerprint';
import { computeUsable } from '../data/compute';
import { translate } from './environment';
import { appliedEffects } from './read';
import { usableByRequirements } from './requirements';
import type { ActorDocument, ItemDocument } from './types';

export function usable(actor: ActorDocument, item: ItemDocument | null): UsableAnswer {
  const id = item?.system?.id;
  const states = computeUsable(appliedEffects(actor), id ? fingerprint(id) : null, translate);
  return states.allowed && item ? usableByRequirements(actor, item) : states;
}
