// À quelle distance l'auteur touche ses infusions, et ce que coûte réinfuser. Tout passe par ces deux fonctions.
import type { InfusionReach } from '../api/types';

const ILLUMINATION = 'ill';

/** Sans talent, en pieds : jamais l'allonge d'une arme (décision de l'humain, #89). */
const TOUCH = 5;
/** Le lien de spren, sans talent. */
const BOND = 30;

export const isIllusion = (surge: string): boolean => surge === ILLUMINATION;

/**
 * En pieds, pour réinfuser et pour reprendre, avec ce que disent les talents de l'auteur : le plus grand l'emporte.
 * Illumination va aussi loin que le lien de spren, sauf si `bonded` est faux (la reprise, au choix du MJ).
 */
export function infusionReach(
  surge: string,
  talents: readonly InfusionReach[] = [],
  bonded = true,
): number {
  const known = talents.filter(({ surges }) => !surges || surges.includes(surge));
  const feet = known.map((reach) => ('feet' in reach ? reach.feet : 0));
  if (!bonded || !isIllusion(surge)) return Math.max(TOUCH, ...feet);
  return Math.max(BOND, ...feet, ...known.map((reach) => ('bond' in reach ? reach.bond : 0)));
}

/** Le coût en actions pour réinfuser, dans la forme du système : une fois par infusion, une seule pour toutes les illusions. */
export const reinfuseCost = (surge: string): { type: 'act' | 'fre'; value: number } => ({
  type: isIllusion(surge) ? 'fre' : 'act',
  value: 1,
});
