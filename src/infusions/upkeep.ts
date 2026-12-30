// La dépense d'une infusion (règle `infusion.upkeep`, docs/api.md, § 11), sans Foundry : dépense-t-elle, et où en est sa
// cadence.
import type { InfusionData, InfusionUpkeep } from '../api/types';
import { resolveAmount } from './data';

/** Un round dure environ dix secondes. */
const ROUNDS_PER_MINUTE = 6;

/** Un point tous les combien de rounds : toujours au moins un, même tiré de rangs nuls. */
export const roundsPerPoint = (
  { every = 1, units = 'rounds' }: InfusionUpkeep,
  ranks: (skill: string) => number,
): number =>
  Math.max(1, resolveAmount(every, ranks)) * (units === 'minutes' ? ROUNDS_PER_MINUTE : 1);

export interface Keeper {
  /** 0 pour un auteur disparu. */
  investiture: number;
  dead: boolean;
  /** Tient-il ou porte-t-il l'objet infusé ? */
  holds: boolean;
}

/**
 * `free` : maintenue gratuitement. `ask` : peut-être, le socle ne sait pas le juger. `end` : elle l'était, et son auteur est
 * mort. `spend` : elle dépense.
 */
export type Verdict = 'free' | 'ask' | 'end' | 'spend';

export function verdictOf({ free }: InfusionUpkeep, { investiture, dead, holds }: Keeper): Verdict {
  if (!free || investiture < 1 || (free === 'held' && !holds)) return 'spend';
  if (free === 'ask') return dead ? 'spend' : 'ask';
  return dead ? 'end' : 'free';
}

export interface Count {
  /** Un point est à dépenser. */
  falls: boolean;
  /** Les rounds comptés vers le prochain point, une fois ce round compté. */
  progress: number;
}

export interface Tick {
  combat: string;
  round: number;
  /** `roundsPerPoint`. */
  every: number;
  /**
   * Chaque round est compté l'un après l'autre (auto) : celui-ci en vaut un. Sinon rien n'est écrit entre deux points, et les
   * rounds passés depuis le dernier compté se lisent d'un coup.
   */
  single: boolean;
}

/**
 * Le compte d'un round ; `null` : déjà compté. Dans une même rencontre, seul un round strictement supérieur au dernier
 * compte : ni un rechargement ni un retour en arrière ne débitent deux fois. Un point au plus par round.
 */
export function countRound(
  { last, progress }: Pick<InfusionData, 'last' | 'progress'>,
  { combat, round, every, single }: Tick,
): Count | null {
  const passed = last?.combat === combat && last.round !== null ? round - last.round : round;
  if (passed <= 0) return null;
  const total = (progress ?? 0) + (single ? 1 : passed);
  return total >= every ? { falls: true, progress: 0 } : { falls: false, progress: total };
}

/**
 * Le round à noter à la pose. Le tour de l'auteur pendant ou après lequel il infuse ne compte pas ; s'il n'a pas encore joué
 * ce round-ci, son prochain tour est dans ce round, et compte. `begun` : a-t-il commencé un tour dans ce round ; `null` : il
 * n'est pas dans la rencontre.
 */
export const placedAt = (round: number, begun: boolean | null): number =>
  begun === false ? round - 1 : round;
