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
  /** Des rounds sans événement : la phase où ils ont commencé (`turnPhase`) ; `null` si aucun tour n'était en cours. */
  phase?: number | null;
  /** L'effet ne porte aucun état : compté en tours, il finit aussi avec la rencontre. */
  statusless?: boolean;
}

export interface ExpiryMoment {
  /** La rencontre de l'événement. */
  combat?: string | null;
  /** Pour `turnStart` et `turnEnd` : le combattant dont le tour commence ou finit. */
  combatant?: string | null;
  /** Pour `turnStart` : la phase du tour qui commence. */
  phase?: number | null;
  /** Les combattants du porteur dans cette rencontre (un boss peut en avoir deux). */
  bearer?: readonly string[];
  /** Le round de l'événement : la rencontre peut déjà en être au suivant. */
  round?: number | null;
  /** Le round où le porteur est entré dans la rencontre. */
  joined?: number | null;
}

const TURN: readonly ExpiryEvent[] = ['turnStart', 'turnEnd'];

/**
 * Le rang d'une phase dans un round : personnages rapides, PNJ rapides, personnages lents, PNJ lents. Une vitesse inconnue
 * (boss du système seul, dont les deux tours ne se distinguent pas) compte comme lente.
 */
export const turnPhase = (character: boolean, speed: string | null | undefined): number =>
  (speed === 'fast' ? 0 : 2) + (character ? 0 : 1);

/** « N rounds », sans événement, compté sur cette rencontre : la règle les finit par phase. */
export const byPhase = (
  { value, units, expiry }: StateDuration,
  start: StateStart,
  combat: string | null | undefined,
): boolean =>
  value !== null &&
  units === 'rounds' &&
  expiry === null &&
  start.round !== null &&
  start.combat !== null &&
  start.combat === combat;

/**
 * « N rounds » finissent au début de la même phase du round dit : au premier tour de cette phase, ou d'une phase plus
 * tardive si personne n'y joue ; à défaut, avec ce round. Sans phase connue, au début du round.
 */
function phaseReached(
  { duration, start, phase = null }: Expirable,
  event: ExpiryEvent,
  moment: ExpiryMoment,
): boolean {
  if (typeof moment.round !== 'number') return false;
  const late = moment.round - start.round! - duration.value!;
  if (late < 0) return false;
  if (event === 'roundStart') return late > 0 || phase === null;
  if (event === 'turnStart') return phase === null || (moment.phase ?? 0) >= phase;
  return event === 'roundEnd';
}

export function expiresOn(effect: Expirable, event: ExpiryEvent, moment: ExpiryMoment): boolean {
  const { duration, start } = effect;
  if (byPhase(duration, start, moment.combat)) return phaseReached(effect, event, moment);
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

/**
 * La durée comptée est-elle atteinte à cet événement ? Compté sur le round de l'événement : Foundry compte sur celui
 * de la rencontre, qui a déjà changé quand un round suivant finit le tour en cours. `native` : la réponse pour
 * les durées qui ne se comptent pas ainsi (temps du monde), donnée en V14 par Foundry.
 */
export function reachedAt(
  { value, units, expiry }: StateDuration,
  start: StateStart,
  { combat = null, round = null, joined = null }: ExpiryMoment,
  native: boolean,
): boolean {
  if (value === null) return true;
  if (round === null) return native;
  const here = start.combat !== null && start.combat === combat;
  const from = here ? start.round : (joined ?? 1);
  if (units === 'rounds' && from !== null) return round - from >= value;
  // Posé avant la rencontre : les tours du porteur depuis qu'il y est entré.
  if (units === 'turns' && !here && TURN.includes(expiry!)) return round - from! + 1 >= value;
  return native;
}

const IN_COMBAT: readonly (ExpiryEvent | null)[] = [...TURN, 'roundStart', 'roundEnd'];

/**
 * Le moment de finir est passé sans que l'événement attendu arrive. La rencontre est finie : ses tours et ses rounds
 * ne viendront plus. Ou le round finit, et le combattant dont le tour comptait n'a pas joué (vaincu, retiré, oublié).
 */
export function overdue(
  { duration, start }: Pick<Expirable, 'duration' | 'start'>,
  event: ExpiryEvent,
  { combat = null, round = null }: ExpiryMoment,
): boolean {
  const { value, units, expiry } = duration;
  if (combat === null || start.combat !== combat) return false;
  if (event === 'combatEnd') {
    const counted = value !== null && (units === 'rounds' || units === 'turns');
    return IN_COMBAT.includes(expiry) || (counted && expiry === null);
  }
  if (event !== 'roundEnd' || !TURN.includes(expiry!)) return false;
  if (value !== null && units !== 'rounds') return false;
  if (round === null || start.round === null) return false;
  return round - start.round >= Math.max(value ?? 0, 1);
}

/**
 * L'effet finira-t-il de lui-même, par la durée qu'il porte ? Une règle générale (`surprised.turnEnd`) le laisse alors.
 * `native` : Foundry compte aussi le temps du monde, et une fin manquée vaut pour toute durée (V14). En V13, une durée
 * comptée doit nommer une étape de rencontre ou se compter en rounds sur celle-ci ; une durée sans compte est laissée tant que le tour ou le round attendu peut
 * encore venir, au plus tard au round qui suit la pose.
 */
export function endsByItself(
  { duration, start }: Pick<Expirable, 'duration' | 'start'>,
  native: boolean,
  { combat = null, round = null }: ExpiryMoment,
): boolean {
  const { value, units, expiry } = duration;
  if (value === null && expiry === null) return false;
  if (native) return true;
  if (byPhase(duration, start, combat)) return true;
  if (value !== null)
    return (units === 'rounds' || units === 'turns') && IN_COMBAT.includes(expiry);
  if (!IN_COMBAT.includes(expiry) || start.combat === null || start.combat !== combat) return true;
  return round !== null && start.round !== null && round - start.round < 2;
}
