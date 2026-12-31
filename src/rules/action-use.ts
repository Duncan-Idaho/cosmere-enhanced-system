// Ce qu'une action fait, trié : ce qui suit la règle `action.use` et ce qui est seulement proposé (`due`, même en auto) ;
// et ce qu'il faut pour l'utiliser. Fonctions pures.
import type { ActionRule, StatusId, StatusRequirement } from '../api/types';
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
    // Le corps d'une infusion : posé avec elle (règle `infusion.place`). Ce que fait sa zone : à qui y entre.
    if (on === 'infuse' || on === 'enter') return;
    // Les cibles touchées ou effleurées ne se connaissent pas ici ; sans montant lisible, il est à demander.
    // Une valeur lue d'un effet sans montant est vide : elle est à demander aussi.
    const missing = !value || !Object.values(value).every(Boolean);
    const unknown = on !== 'use' || (status !== undefined && isValued(status) && missing);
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

export type UnmetStatus = { kind: 'has' | 'lacks'; status: StatusId };
export type Unmet = UnmetStatus | { kind: 'skillRank'; skill: string; min: number };

type Bearer = Pick<Requirer, 'has'>;

function unmetStatus({ has, lacks }: StatusRequirement, actor: Bearer): UnmetStatus | null {
  const forbidden = lacks?.find((status) => actor.has(status));
  if (forbidden) return { kind: 'lacks', status: forbidden };
  const missing = has?.find((status) => !actor.has(status));
  return missing ? { kind: 'has', status: missing } : null;
}

export function unmetRequirement({ requires }: ActionRule, actor: Requirer): Unmet | null {
  if (!requires) return null;
  const unmet = unmetStatus(requires, actor);
  if (unmet) return unmet;
  const rank = requires.skillRank;
  return rank && actor.rank(rank.skill) < rank.min ? { kind: 'skillRank', ...rank } : null;
}

/** La première cible qui ne convient pas ; `none` : il en faut une. Toutes doivent convenir. */
export function unmetTarget<T extends Bearer>(
  { requires }: ActionRule,
  targets: readonly T[],
): 'none' | (UnmetStatus & { target: T }) | null {
  const wanted = requires?.targets;
  if (!wanted?.has?.length && !wanted?.lacks?.length) return null;
  if (!targets.length) return 'none';
  for (const target of targets) {
    const unmet = unmetStatus(wanted, target);
    if (unmet) return { ...unmet, target };
  }
  return null;
}

/** Les états malgré lesquels l'action se dit permise : exiger un état, c'est aussi être permise sous cet état. */
export const allowedStatuses = (rule: ActionRule | null): StatusId[] => [
  ...(rule?.allowedWhile ?? []),
  ...(rule?.requires?.has ?? []),
];
