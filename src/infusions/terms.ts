// À quelle distance l'auteur touche ses infusions, et ce que coûte réinfuser. Tout passe par ces deux fonctions : la portée
// par surge et les talents qui la changent restent à préciser (issue #86).

const ILLUMINATION = 'ill';

/**
 * En pieds, pour réinfuser et pour reprendre : 5, jamais l'allonge d'une arme (décision de l'humain, #89). Illumination va
 * aussi loin que le lien de spren, que le socle ne connaît pas : elle n'est pas jugée.
 */
export const infusionReach = (surge: string): number => (surge === ILLUMINATION ? Infinity : 5);

/** Le coût en actions pour réinfuser une infusion, dans la forme du système. */
export const reinfuseCost = (surge: string): { type: 'act' | 'fre'; value: number } => ({
  type: surge === ILLUMINATION ? 'fre' : 'act',
  value: 1,
});
