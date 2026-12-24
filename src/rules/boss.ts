// Un boss a deux tours par round : à la fin duquel une règle de fin de tour agit.

/**
 * `speed` : le tour qui finit ; `null` quand ses deux tours ne se distinguent pas (système seul), et la règle agit
 * alors à la fin du tour vu.
 */
export function bossActs(speed: 'fast' | 'slow' | null, when: 'fast' | 'slow' | 'both'): boolean {
  return when === 'both' || speed === null || speed === when;
}
