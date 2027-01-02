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

/** Une relation « parent » d'une action, comme le système l'écrit. */
export interface Parent {
  id: string;
  itemType: string;
  uuid: string;
}

export type Filing = { do: 'keep' | 'mark' | 'add' } | { do: 'repoint'; id: string };

/**
 * Ranger une action sous le pouvoir de sa surge. Rangée une fois : une relation que le MJ retire ensuite ne revient pas.
 * Un personnage copié garde des relations vers les objets de l'original : elles sont refaites.
 */
export function filing({
  parents,
  power,
  owned,
  filed,
  token = false,
}: {
  parents: readonly Parent[];
  /** L'uuid du pouvoir sur ce personnage. */
  power: string;
  /** Les uuid de tous ses pouvoirs. */
  owned: ReadonlySet<string>;
  filed: boolean;
  /** Le personnage d'un jeton non lié. */
  token?: boolean;
}): Filing {
  if (parents.some(({ uuid }) => uuid === power)) return { do: filed ? 'keep' : 'mark' };
  const stale = parents.find(({ itemType, uuid }) => itemType === 'power' && !owned.has(uuid));
  if (stale) return token ? { do: 'keep' } : { do: 'repoint', id: stale.id };
  return { do: !parents.length && !filed ? 'add' : 'keep' };
}

/**
 * « Réinfuser » sert à qui a une surge, ou une action qui infuse. Elle n'est ajoutée que quand l'une arrive : absente au
 * démarrage, elle a pu être supprimée exprès. `removable` : le socle l'a ajoutée et personne ne l'a modifiée.
 */
export function settleReinfuse({
  enabled,
  can,
  owned,
  removable,
  marked,
  gaining,
}: {
  enabled: boolean;
  can: boolean;
  owned: boolean;
  removable: boolean;
  marked: boolean;
  gaining: boolean;
}): 'add' | 'remove' | 'mark' | 'unmark' | null {
  if (!can) {
    if (removable) return 'remove';
    return marked && !owned ? 'unmark' : null;
  }
  if (!enabled || marked) return null;
  if (owned) return 'mark';
  return gaining ? 'add' : null;
}
