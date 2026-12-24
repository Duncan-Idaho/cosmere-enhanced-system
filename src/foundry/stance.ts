// La posture en cours, telle que le système la tient, et ce qu'elle change aux jets et aux coûts.
import { fingerprint } from '../catalog/fingerprint';
import type { AppliedEffect } from '../data/compute';
import { END_STANCE, STANCE_MODALITY, STANCES } from '../stances/definitions';
import type { ActorDocument } from './types';

/** `system.id` de la posture, ou `null` : aucune, ou quittée. */
export function stanceOf(actor: ActorDocument): string | null {
  const mode = actor.getMode?.(STANCE_MODALITY);
  return typeof mode === 'string' && mode && mode !== END_STANCE ? mode : null;
}

/** La posture en cours comme un effet de plus, pour la donnée calculée ; `null` si elle ne change rien. */
export function stanceEffect(actor: ActorDocument, applied: AppliedEffect[]): AppliedEffect | null {
  const stance = stanceOf(actor);
  const builtin = stance && STANCES[fingerprint(stance)];
  if (!stance || !builtin) return null;
  const talent = [...actor.items].find(
    ({ system }) => system.id === stance && system.modality === STANCE_MODALITY,
  );
  // Ce qu'un effet du talent dit lui-même l'emporte sur la liste.
  const own = { ...builtin };
  for (const effect of talent ? applied : []) {
    if (!effect.uuid.startsWith(`${talent!.uuid}.`)) continue;
    for (const name of Object.keys(effect.own)) delete own[name as keyof typeof own];
  }
  return {
    uuid: talent?.uuid ?? actor.uuid,
    name: talent?.name ?? stance,
    item: null,
    statuses: [],
    level: 1,
    defined: true,
    own,
    key: `${STANCE_MODALITY}:${stance}`,
  };
}
