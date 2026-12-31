// Les actions du socle qu'une surge donne (issue #95) : lesquelles ajouter ou retirer. Fonction pure.

export interface Given {
  /** Le `system.id` de l'action du pack. */
  id: string;
  /** Le `system.id` du pouvoir qui la donne. */
  power: string;
}

export interface Holding {
  /** Faux : le réglage est coupé. */
  enabled: boolean;
  /** Les pouvoirs de surge que le personnage a. */
  powers: ReadonlySet<string>;
  /** Les `system.id` de ses actions. */
  owned: ReadonlySet<string>;
  /** Celles de ses actions que le socle a ajoutées. */
  granted: ReadonlySet<string>;
  /** Celles que le socle lui a déjà données, supprimées depuis ou non. */
  marked: ReadonlySet<string>;
}

export interface Settlement {
  add: string[];
  remove: string[];
  mark: string[];
  unmark: string[];
}

/**
 * Une action déjà donnée et absente a été supprimée exprès : elle ne revient qu'avec une surge perdue puis reprise. Couper
 * le réglage n'oublie pas ces suppressions.
 */
export function settle(actions: readonly Given[], holding: Holding): Settlement {
  const { enabled, powers, owned, granted, marked } = holding;
  const result: Settlement = { add: [], remove: [], mark: [], unmark: [] };
  for (const { id, power } of actions) {
    const has = powers.has(power);
    if (has && enabled) {
      if (!marked.has(id)) {
        if (!owned.has(id)) result.add.push(id);
        result.mark.push(id);
      }
      continue;
    }
    if (granted.has(id)) result.remove.push(id);
    if (marked.has(id) && (!has || granted.has(id) || owned.has(id))) result.unmark.push(id);
  }
  return result;
}
