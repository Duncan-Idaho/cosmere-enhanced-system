// Le soin que donne une infusion au début du tour de son porteur (règle `infusion.heal`, docs/api.md, § 11), sans Foundry.
import type { EffectFlags } from '../api/types';

export type HealedAt = NonNullable<EffectFlags['healed']>;

/**
 * Ce tour vient-il après le dernier qui a soigné ? Un boss a deux tours par round, le rapide d'abord ; qui n'en a qu'un
 * peut avoir changé de vitesse après un retour en arrière, et n'est pas soigné de nouveau.
 */
export function healsAt(last: HealedAt | undefined, turn: HealedAt, boss: boolean): boolean {
  if (!last || last.combat !== turn.combat) return true;
  if (turn.round !== last.round) return turn.round > last.round;
  return boss && last.speed === 'fast' && turn.speed === 'slow';
}

interface Step {
  value: number;
  formula: string;
}

/** Le dé d'une surge d'après ses rangs : celui du dernier palier atteint, à défaut le premier. */
export const surgeDie = (steps: readonly Step[], rank: number): string | undefined =>
  (steps.filter(({ value }) => value <= rank).at(-1) ?? steps[0])?.formula;

/** Une infusion et le bonus qu'elle donne, par champ du système. */
export interface Bonus {
  id: string;
  surge: string;
  key: string;
  amount: number;
}

/**
 * De plusieurs infusions d'une même surge qui augmentent le même champ, seule la plus forte agit ; à égalité, la première
 * par identifiant, la même chez tous.
 */
export const outdone = (own: Bonus, others: readonly Bonus[]): boolean =>
  others.some(
    ({ id, surge, key, amount }) =>
      id !== own.id &&
      surge === own.surge &&
      key === own.key &&
      (amount > own.amount || (amount === own.amount && id < own.id)),
  );
