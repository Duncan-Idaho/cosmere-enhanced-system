// « Son N-ième tour à venir », sans Foundry : quel combattant, et dans combien de rounds. Foundry 14 compte les tours de
// tout le monde, dans l'ordre de la liste ; ici chacun joue quand il veut dans le round, et un boss joue deux fois. Un
// round, lui, donne un tour et un seul à chaque combattant : la durée se range donc en rounds, comptés sur le tour d'un
// combattant précis (docs/api.md, § 3, « Durée et fin »).
import type { StateDuration, StateStart } from '../api/types';

/** Un combattant du personnage dont les tours comptent. */
export interface Seat {
  id: string;
  /** Son tour de ce round est commencé, ou fini. */
  started: boolean;
  /** Son tour est rapide : il passe avant le lent. */
  fast: boolean;
}

export interface Seating {
  seats: readonly Seat[];
  /** Le combattant dont c'est le tour. */
  running: string | null;
}

/** `count` à 0 : le tour en cours s'il est à lui, sinon le prochain. */
export function nthTurn(
  { seats, running }: Seating,
  count: number,
): { combatant: string; rounds: number } | null {
  if (!seats.length) return null;
  if (count === 0 && running && seats.some(({ id }) => id === running)) {
    return { combatant: running, rounds: 0 };
  }
  const ordered = [...seats].sort((a, b) => Number(b.fast) - Number(a.fast));
  const left = ordered.filter(({ id, started }) => !started && id !== running);
  const index = Math.max(count, 1) - 1;
  if (index < left.length) return { combatant: left[index]!.id, rounds: 0 };
  const after = index - left.length;
  return {
    combatant: ordered[after % ordered.length]!.id,
    rounds: 1 + Math.floor(after / ordered.length),
  };
}

/** Une durée comptée en tours d'un personnage, prête à ranger ; les autres durées sont rendues telles quelles. */
export function countInRounds<S extends Pick<StateStart, 'combatant'>>(
  duration: StateDuration,
  start: S,
  seating: Seating,
): { duration: StateDuration; start: S } {
  const { value, units, expiry } = duration;
  if (value === null || units !== 'turns' || (expiry !== 'turnStart' && expiry !== 'turnEnd')) {
    return { duration, start };
  }
  const turn = nthTurn(seating, expiry === 'turnStart' ? Math.max(value, 1) : value);
  if (!turn) return { duration, start };
  return {
    duration: { value: turn.rounds, units: 'rounds', expiry },
    start: { ...start, combatant: turn.combatant },
  };
}
