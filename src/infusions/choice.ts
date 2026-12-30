// Ce que la fenêtre « Réinfuser » propose (issue #105) : une seule infusion extérieure à la fois, les illusions à part.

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

/**
 * Au début du tour, ce qui finirait à la validation : les infusions de la fenêtre perdent toutes un point. Sur soi, elle
 * finit si on ne la continue pas, ou si l'investiture ne la paie pas ; les autres, à leur dernier point et sans ajout.
 */
export function ending(
  own: { id: string; kept: boolean }[],
  others: { id: string; points: number; added: number }[],
  investiture: number,
): string[] {
  let left = investiture;
  const unpaid = own.filter(({ kept }) => !kept || left-- < 1);
  const empty = others.filter(({ points, added }) => points + added <= 1);
  return [...unpaid, ...empty].map(({ id }) => id);
}
