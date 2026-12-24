// Prendre une posture par l'action d'un talent : la partie « posture » de la règle `action.use`. Le système ne change de
// posture que si l'action utilisée porte la modalité ; dans certains contenus seul le talent la porte, et l'action
// qu'il contient a une modalité vide et parfois un identifiant écrit autrement (avec ou sans tirets).
import type { RuleMode } from '../api/types';
import { STANCE_MODALITY } from '../stances/definitions';

/** `rule` : suit la règle `action.use` ; les deux autres valent même quand elle dit le contraire. */
export const STANCE_ON_USE = ['rule', 'always', 'never'] as const;
export type StanceOnUse = (typeof STANCE_ON_USE)[number];

export interface UsedAction {
  type: string;
  system: { id?: string; modality?: string | null };
  parent?: unknown;
}

const bare = (id?: string) => id?.replaceAll('-', '');

/** La posture que cette action fait prendre et que le système ne prendra pas, ou `null`. */
export function talentStance(item: UsedAction): string | null {
  if (item.type !== 'action' || item.system.modality) return null;
  const talent = item.parent as Partial<UsedAction> | null | undefined;
  if (talent?.type !== 'talent' || talent.system?.modality !== STANCE_MODALITY) return null;
  const stance = talent.system.id;
  // Une autre action du talent (une réaction, par exemple) ne fait pas prendre la posture.
  return stance && bare(item.system.id) === bare(stance) ? stance : null;
}

export const takesStance = (choice: StanceOnUse, mode: RuleMode): boolean =>
  choice === 'always' || (choice === 'rule' && mode === 'auto');
