// La pose à l'usage d'une action (règle `infusion.place`), sans Foundry : où poser, et faut-il un accord.
import type { InfusionTarget, RuleMode } from '../api/types';

export interface Aim {
  /** `self` ou l'UUID d'un personnage ; absent : à dire par qui accepte (un objet, un lieu, ou aucune cible visée). */
  into?: string;
  /** Les personnages visés en plus. */
  more: string[];
}

/** Où va l'infusion, d'après ce que l'action peut infuser et les personnages visés au moment de l'usage. */
export function aim(into: readonly InfusionTarget[], targets: string[], author: string): Aim {
  const others = [...new Set(targets)].filter((uuid) => uuid !== author);
  if (into.includes('character') && others.length) {
    // S'être visé avec d'autres : on est une des cibles en plus.
    const own = into.includes('self') && targets.includes(author) ? [author] : [];
    return { into: others[0]!, more: [...others.slice(1), ...own] };
  }
  // Un objet ou un lieu possible : ce n'est soi que si l'on s'est visé.
  const elsewhere = into.includes('item') || into.includes('location');
  if (into.includes('self') && (targets.includes(author) || !elsewhere)) {
    return { into: 'self', more: [] };
  }
  return { more: [] };
}

export interface Placement {
  mode: RuleMode;
  /** L'action fait un test, que le socle ne juge pas. */
  test: boolean;
  /** Qui agit possède la cible ; `null` : la cible reste à dire. */
  owned: boolean | null;
}

/** `play` : posée tout de suite. `due` : elle attend un accord. */
export const placement = ({ mode, test, owned }: Placement): 'play' | 'due' =>
  test || owned === null || (mode === 'manual' && !owned) ? 'due' : 'play';

interface Consumed {
  type?: string;
  resource?: string;
  value?: { actual?: number };
}

/** L'investiture validée dans la fenêtre de dépense du système (`consumeResponse` de `cosmere-rpg.useItem`). */
export const paidInvestiture = (consumed: readonly Consumed[] | null | undefined): number =>
  (consumed ?? [])
    .filter(({ type, resource }) => type === 'resource' && resource === 'inv')
    .reduce((sum, { value }) => sum + (value?.actual ?? 0), 0);
