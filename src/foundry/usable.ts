// Une action est-elle permise à ce personnage : par ses états, puis par ce que l'action exige (docs/api.md, § 7).
import type { ActionRule, UsableAnswer } from '../api/types';
import { fingerprint } from '../catalog/fingerprint';
import { computeUsable } from '../data/compute';
import { allowedStatuses } from '../rules/action-use';
import { catalogApi } from './catalog';
import { translate } from './environment';
import { appliedEffects } from './read';
import { usableByRequirements } from './requirements';
import type { ActorDocument, ItemDocument } from './types';

export function usable(actor: ActorDocument, item: ItemDocument | null): UsableAnswer {
  const id = item?.system?.id;
  const rule = item && (catalogApi.find(item as never) as ActionRule | null);
  const states = computeUsable(
    appliedEffects(actor),
    id ? fingerprint(id) : null,
    allowedStatuses(rule),
    translate,
  );
  return states.allowed && item ? usableByRequirements(actor, item) : states;
}
