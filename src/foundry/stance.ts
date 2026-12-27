// La posture en cours, telle que le système la tient, et ce qu'elle change aux jets et aux coûts.
import { fingerprint } from '../catalog/fingerprint';
import type { AppliedEffect } from '../data/compute';
import { readContributions } from '../states/contributions';
import { END_STANCE, STANCE_MODALITY, STANCES } from '../stances/definitions';
import { hooks, isAuthor, logError } from './environment';
import { changesOf } from './read';
import type { ActorDocument } from './types';

interface Carrier {
  system: { id?: string; modality?: string | null };
}

/** L'objet du personnage qui porte cette posture. */
const carrier = (actor: ActorDocument, stance: string) =>
  [...actor.items].find(
    ({ system }) => system.id === stance && system.modality === STANCE_MODALITY,
  );

/** Le mode que le système a noté, même si plus rien ne le porte. */
function noted(actor: ActorDocument): string | null {
  const mode = actor.getMode?.(STANCE_MODALITY);
  return typeof mode === 'string' && mode && mode !== END_STANCE ? mode : null;
}

/** `system.id` de la posture, ou `null` : aucune, quittée, ou sans l'objet qui la porte. */
export function stanceOf(actor: ActorDocument): string | null {
  const stance = noted(actor);
  return stance && carrier(actor, stance) ? stance : null;
}

/** La posture en cours comme un effet de plus, pour la donnée calculée ; `null` si elle ne change rien. */
export function stanceEffect(actor: ActorDocument): AppliedEffect | null {
  const stance = stanceOf(actor);
  const builtin = stance && STANCES[fingerprint(stance)];
  if (!stance || !builtin) return null;
  const talent = carrier(actor, stance)!;
  // Ce qu'un effet du talent dit lui-même l'emporte sur la liste.
  const own = { ...builtin };
  // L'effet se reconnaît à l'objet qui le porte : pendant la création du personnage, rien n'a encore d'UUID.
  for (const effect of actor.allApplicableEffects()) {
    if (!effect.active || effect.parent !== talent) continue;
    for (const name of Object.keys(readContributions(changesOf(effect)))) {
      delete own[name as keyof typeof own];
    }
  }
  return {
    uuid: talent.uuid ?? actor.uuid,
    name: talent.name,
    item: null,
    statuses: [],
    level: 1,
    defined: true,
    own,
    key: `${STANCE_MODALITY}:${stance}`,
  };
}

/**
 * Retirer l'objet de la posture tenue la quitte (#71) : le système garde le mode, et le remettre la ferait reprendre sans
 * geste du joueur.
 */
export function registerStanceRemoval(): void {
  hooks().on(
    'deleteItem',
    (item: Carrier & { parent: ActorDocument | null }, _: unknown, user: string) => {
      const actor = item.parent;
      const { id, modality } = item.system;
      if (actor?.documentName !== 'Actor' || !isAuthor(user)) return;
      if (modality !== STANCE_MODALITY || !id || noted(actor) !== id || carrier(actor, id)) return;
      // Pas `clearMode` : il ne désactive pas l'effet de la posture.
      actor.setMode!(STANCE_MODALITY, END_STANCE).catch((error: unknown) =>
        logError('stance', error),
      );
    },
  );
}
