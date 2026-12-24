// Un effet finit-il sur cet événement ? Sans Foundry (docs/api.md, § 3, « Durée et fin »).
import type { ExpiryEvent, StateDuration, StateStart } from '../api/types';

export interface Expirable {
  duration: StateDuration;
  start: StateStart;
  /** La durée comptée est atteinte ; toujours vrai pour une durée sans compte (`value: null`). */
  reached: boolean;
}

export interface ExpiryMoment {
  /** La rencontre de l'événement. */
  combat?: string | null;
  /** Pour `turnStart` et `turnEnd` : le combattant dont le tour commence ou finit. */
  combatant?: string | null;
  /** Les combattants du porteur dans cette rencontre (un boss peut en avoir deux). */
  bearer?: readonly string[];
}

const TURN: readonly ExpiryEvent[] = ['turnStart', 'turnEnd'];

export function expiresOn(effect: Expirable, event: ExpiryEvent, moment: ExpiryMoment): boolean {
  const { duration, start } = effect;
  if (duration.expiry !== event || !effect.reached) return false;
  if (!TURN.includes(event)) return true;
  if (!moment.combatant) return false;
  // Le tour qui compte : celui dit à la pose, dans la même rencontre ; sinon celui du porteur.
  if (start.combatant && start.combat === (moment.combat ?? null)) {
    return start.combatant === moment.combatant;
  }
  return (moment.bearer ?? []).includes(moment.combatant);
}
