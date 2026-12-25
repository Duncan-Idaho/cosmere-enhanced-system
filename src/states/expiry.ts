// Un effet finit-il sur cet événement ? Sans Foundry (docs/api.md, § 3, « Durée et fin »).
import type { ExpiryEvent, StateDuration, StateStart } from '../api/types';
import { MODULE_ID } from '../constants';

const EVENTS: readonly string[] = [
  ...['combatStart', 'combatEnd', 'roundStart', 'roundEnd', 'turnStart', 'turnEnd'],
  ...['rest', 'longRest', 'moveOrAttack', 'sceneEnd'].map((event) => `${MODULE_ID}.${event}`),
];
const UNITS = ['rounds', 'turns', 'seconds', 'minutes', 'hours', 'days', 'months', 'years'];

/** Une durée donnée en partie, complétée. */
export const wholeDuration = (given: Partial<StateDuration>): StateDuration => ({
  value: null,
  units: 'seconds',
  expiry: null,
  ...given,
});

export function validDuration({ value, units, expiry }: StateDuration): boolean {
  return (
    (value === null || (Number.isInteger(value) && value >= 0)) &&
    UNITS.includes(units) &&
    (expiry === null || EVENTS.includes(expiry))
  );
}

export interface Expirable {
  duration: StateDuration;
  start: StateStart;
  /** La durée comptée est atteinte ; toujours vrai pour une durée sans compte (`value: null`). */
  reached: boolean;
  /** L'effet ne porte aucun état : compté en tours, il finit aussi avec la rencontre. */
  statusless?: boolean;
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
  if (
    event === 'combatEnd' &&
    effect.statusless &&
    TURN.includes(duration.expiry as ExpiryEvent) &&
    start.combat === (moment.combat ?? null)
  ) {
    return true;
  }
  if (duration.expiry !== event || !effect.reached) return false;
  if (!TURN.includes(event)) return true;
  if (!moment.combatant) return false;
  // Le tour qui compte : celui dit à la pose, dans la même rencontre ; sinon celui du porteur.
  if (start.combatant && start.combat === (moment.combat ?? null)) {
    return start.combatant === moment.combatant;
  }
  return (moment.bearer ?? []).includes(moment.combatant);
}
