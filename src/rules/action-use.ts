// Ce qu'une action fait, trié : ce qui suit la règle `action.use` et ce qui est seulement proposé (`due`, même en auto) ;
// et ce qu'il faut pour l'utiliser. Fonctions pures.
import type { ActionRule, StatusId } from '../api/types';
import { isValued } from '../states/values';

export type RuleSource = 'item' | 'module' | 'builtin' | 'text';

/** Les rangs des `applies` et des `removes` retenus. */
export interface Selection {
  applies: number[];
  removes: number[];
}

export interface Parts {
  follow: Selection;
  offered: Selection;
}

export interface Context {
  from: RuleSource;
  systemId: string | undefined;
  /** Le réglage : les états du catalogue et de la liste intégrée sont seulement annoncés. */
  announce: boolean;
}

/** Brace du système : la seule entrée que les modules d'origine appliquaient sans clic. */
const ALWAYS_FOLLOWS = 'brace';

export function partition(rule: ActionRule, { from, systemId, announce }: Context): Parts {
  const parts: Parts = {
    follow: { applies: [], removes: [] },
    offered: { applies: [], removes: [] },
  };
  const catalogued = from === 'module' || from === 'builtin';
  const held = from === 'text' || (announce && catalogued && systemId !== ALWAYS_FOLLOWS);
  rule.applies?.forEach(({ on, status, value }, index) => {
    // Les cibles touchées ne se connaissent pas ici ; sans montant lisible, il est à demander.
    const unknown = on === 'hit' || (status !== undefined && isValued(status) && !value);
    parts[held || unknown ? 'offered' : 'follow'].applies.push(index);
  });
  rule.removes?.forEach((_, index) => parts[held ? 'offered' : 'follow'].removes.push(index));
  return parts;
}

export const empty = ({ applies, removes }: Selection): boolean =>
  !applies.length && !removes.length;

export interface Requirer {
  has(status: StatusId): boolean;
  rank(skill: string): number;
}

export type Unmet =
  { kind: 'has' | 'lacks'; status: StatusId } | { kind: 'skillRank'; skill: string; min: number };

export function unmetRequirement({ requires }: ActionRule, actor: Requirer): Unmet | null {
  const forbidden = requires?.lacks?.find((status) => actor.has(status));
  if (forbidden) return { kind: 'lacks', status: forbidden };
  const missing = requires?.has?.find((status) => !actor.has(status));
  if (missing) return { kind: 'has', status: missing };
  const rank = requires?.skillRank;
  return rank && actor.rank(rank.skill) < rank.min ? { kind: 'skillRank', ...rank } : null;
}
