// Repos, santé à 0 et retour : ce que chaque règle décide, sans Foundry.
import type { StateInstance } from '../api/types';

export type RestType = 'short' | 'long';

/** Quel repos finit Empowered : tout repos, ou le repos long seulement. */
export type EmpoweredRest = 'rest' | 'long';

export const endsEmpowered = (rest: RestType, choice: EmpoweredRest): boolean =>
  choice === 'rest' || rest === 'long';

/**
 * L'Exhausted qu'un repos long baisse : le plus haut de ceux posés sur le personnage. Celui d'une blessure ou d'un autre
 * objet est laissé : c'est l'objet qui décide de sa fin.
 */
export function restedExhausted(instances: readonly StateInstance[]): StateInstance | null {
  return instances
    .filter(({ removable }) => removable)
    .reduce<StateInstance | null>(
      (highest, instance) => (!highest || instance.level > highest.level ? instance : highest),
      null,
    );
}

/** Seuls un personnage et un adversaire tombent à 0. */
export const canFall = (type: string): boolean => type === 'character' || type === 'adversary';

/** Le passage de plus de 0 à 0, ou l'inverse ; `null` : ni l'un ni l'autre. */
export function crossing(before: number, after: number): 'fall' | 'recover' | null {
  if (before > 0 === after > 0) return null;
  return after > 0 ? 'recover' : 'fall';
}
