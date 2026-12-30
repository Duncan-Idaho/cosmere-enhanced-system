// Ce que la fenêtre « Réinfuser » propose et retient (issue #105) : une seule infusion extérieure par tour, les illusions à
// part.

/** Jusqu'à 4 infusions, des boutons radio ; au-delà, une liste déroulante. */
export const asList = (count: number): boolean => count > 4;

export interface Entry {
  id: string;
  illusion: boolean;
  /** Hors de portée, sans que le MJ le permette. */
  blocked: boolean;
}

/** D'où la fenêtre s'ouvre : le début du tour, l'action, ou le bouton d'une infusion de la fiche. */
export type Origin = { from: 'turn' } | { from: 'action' } | { from: 'sheet'; id: string };

/** Ce qui est choisi d'emblée : `pick` parmi les infusions extérieures, `illusion` celle à qui proposer 1 point. */
export function preselect(entries: Entry[], origin: Origin): { pick: string; illusion: string } {
  const reachable = entries.filter(({ blocked }) => !blocked);
  const chosen =
    origin.from === 'sheet'
      ? reachable.find(({ id }) => id === origin.id)
      : origin.from === 'action' && reachable.length === 1
        ? reachable[0]
        : undefined;
  return {
    pick: chosen && !chosen.illusion ? chosen.id : '',
    illusion: chosen?.illusion ? chosen.id : '',
  };
}

/** Les infusions sur soi continuées se paient d'abord ; le reste se sert dans l'ordre demandé. */
export function allot(
  wanted: number[],
  investiture: number,
  kept: number,
): { points: number[]; left: number } {
  let left = Math.max(0, investiture - kept);
  const points = wanted.map((asked) => {
    const given = Math.min(Math.max(0, Math.trunc(asked || 0)), left);
    left -= given;
    return given;
  });
  return { points, left };
}

/** L'infusion extérieure d'une part, les illusions de l'autre : chacune une fois par tour. */
export type Part = 'one' | 'illusions';

/** Le compte d'un tour à l'autre, en mémoire seulement. */
export function createTurnLimit() {
  const used = new Set<string>();
  const key = (combat: string, author: string, part: Part) => `${combat}|${author}|${part}`;
  return {
    taken: (combat: string, author: string, part: Part) => used.has(key(combat, author, part)),
    /** Faux : déjà pris ce tour. */
    take(combat: string, author: string, part: Part): boolean {
      if (used.has(key(combat, author, part))) return false;
      used.add(key(combat, author, part));
      return true;
    },
    release(combat: string, author: string, part: Part): void {
      used.delete(key(combat, author, part));
    },
    newTurn(combat: string, author: string): void {
      this.release(combat, author, 'one');
      this.release(combat, author, 'illusions');
    },
  };
}
