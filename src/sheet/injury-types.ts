// Le type de blessure de chaque résultat d'une table de trois lignes : le plus bas est la mort, le plus haut la plaie.
const TYPES = ['death', 'permanent_injury', 'flesh_wound'];

/** `null` : la table n'a pas la forme attendue. */
export function injuryTypes<R extends { range: [number, number] }>(
  results: readonly R[],
): Map<R, string> | null {
  if (results.length !== TYPES.length) return null;
  const ranked = [...results].sort((a, b) => a.range[0] - b.range[0]);
  return new Map(ranked.map((result, index) => [result, TYPES[index]!]));
}
