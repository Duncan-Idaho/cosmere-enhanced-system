// L'état que porte une blessure, d'après son type et le dé de la table d'effets du système, sans Foundry.
import type { StatusId } from '../api/types';

/**
 * La table d'effets du système. Ses résultats n'ont pas de donnée exploitable : la correspondance ne tient qu'à cet
 * identifiant et au chiffre tiré, jamais au texte.
 */
export const EFFECTS_TABLE_UUID = 'Compendium.cosmere-rpg.tables.RollTable.VZKozajxpYEmjeL5';

/** Surprised d'une blessure : tant qu'elle dure, ou au début de chaque rencontre. */
export type InjurySurprised = 'injury' | 'combat';

export interface InjuryState {
  status: StatusId;
  levels: number;
}

const state = (status: StatusId, levels = 1): InjuryState => ({ status, levels });

// 8, la main inutilisable, n'a pas d'état dans le système.
const BY_ROLL: Readonly<Record<number, InjuryState>> = {
  1: state('exhausted'),
  2: state('exhausted'),
  3: state('exhausted', 2),
  4: state('slowed'),
  5: state('slowed'),
  6: state('disoriented'),
  7: state('surprised'),
};

/** Une blessure mortelle porte Dead, sans jet d'effet. */
export const isDeath = (type: string): boolean => type === 'death';

/** L'état à poser ; `null` : la blessure n'en a pas. `roll` : le dé de la table, `null` pour une blessure mortelle. */
export function injuryState(type: string, roll: number | null): InjuryState | null {
  if (isDeath(type)) return state('dead');
  return (roll !== null && BY_ROLL[roll]) || null;
}
