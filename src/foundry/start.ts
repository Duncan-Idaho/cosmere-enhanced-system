// Le moment de la pose d'un effet : la rencontre, et le combattant dont les tours comptent pour sa fin.
import type { StateDuration, StateStart } from '../api/types';
import { MODULE_ID } from '../constants';
import { byPhase } from '../states/expiry';
import { countInRounds, nthTurn, type Seating } from '../states/turn-count';
import { generation, hooks, logError } from './environment';
import { readDuration, readStart } from './read';
import { currentPhase, runningCombatant } from './turns';
import type { ActorDocument, CombatantDocument, CombatDocument, EffectDocument } from './types';

/** Les combattants d'un personnage : un boss peut en avoir deux, un par tour. */
export const seatsOf = (combat: CombatDocument, actor: string | undefined): CombatantDocument[] =>
  actor ? [...combat.combatants].filter((combatant) => combatant.actor?.uuid === actor) : [];

function seatingOf(combat: CombatDocument, actor: string | undefined): Seating {
  const running = runningCombatant(combat);
  return {
    running,
    seats: seatsOf(combat, actor).map(({ id, activated, turnSpeed }) => ({
      id,
      started: activated === true || id === running,
      fast: turnSpeed === 'fast',
    })),
  };
}

/** A-t-il commencé un tour dans ce round ? */
export const hasBegun = (combat: CombatDocument, actor: string): boolean =>
  seatingOf(combat, actor).seats.some(({ started }) => started);

/** A-t-il encore un tour à jouer dans ce round, ou un tour en cours ? */
export function isAwaited(combat: string, actor: string): boolean {
  const found = game.combats!.get(combat) as unknown as CombatDocument | undefined;
  if (!found) return false;
  const { seats, running } = seatingOf(found, actor);
  return seats.some(({ id, started }) => !started || id === running);
}

/** La rencontre en cours du personnage ; à défaut, celle qui est affichée. */
export function combatFor(actor: ActorDocument): CombatDocument | undefined {
  const all = [game.combat, ...(game.combats ?? [])] as unknown as (CombatDocument | null)[];
  const combats = all.filter((combat) => combat?.started) as CombatDocument[];
  return combats.find((combat) => seatsOf(combat, actor.uuid).length > 0) ?? combats[0];
}

/**
 * La rencontre, le round, le tour en cours et le combattant du personnage : des deux tours d'un boss, celui que l'événement
 * de la durée verra arriver le premier. V13 : seulement pour une durée comptée ; sans compte, c'est son premier combattant.
 */
export function currentStart(
  actor: ActorDocument,
  { value = null, expiry = null }: Partial<StateDuration> = {},
): StateStart {
  const combat = combatFor(actor);
  const first = combat && seatsOf(combat, actor.uuid)[0]?.id;
  const next =
    combat && (generation() >= 14 || value !== null)
      ? nthTurn(seatingOf(combat, actor.uuid), expiry === 'turnStart' ? 1 : 0)?.combatant
      : undefined;
  return {
    combat: combat?.id ?? null,
    combatant: next ?? first ?? null,
    round: combat?.round ?? null,
    turn: combat?.turn ?? null,
    time: game.time!.worldTime,
  };
}

/**
 * Une durée comptée en tours d'un combattant, rangée en rounds sur le bon tour (states/turn-count.ts). Des tours sans
 * événement finissent avec eux. Rien ne change hors rencontre.
 */
export function anchor<S extends StateStart>(
  duration: StateDuration,
  start: S,
): { duration: StateDuration; start: S } {
  const combat = (start.combat && game.combats!.get(start.combat)) as unknown as
    CombatDocument | undefined;
  if (!combat?.started || start.round !== combat.round) {
    return { duration, start };
  }
  const actor = start.combatant ? combat.combatants.get(start.combatant)?.actor?.uuid : undefined;
  const expiry = duration.units === 'turns' ? (duration.expiry ?? 'turnEnd') : duration.expiry;
  const done = countInRounds({ ...duration, expiry }, start, seatingOf(combat, actor));
  // Rien à ranger : la durée reste telle qu'elle est écrite.
  return done.duration.units === duration.units ? { duration, start } : done;
}

/**
 * Ce qu'un effet compté en « N rounds » note en plus : la phase où il commence, que le format de Foundry ne sait pas dire.
 * Drapeau `phase` du module ; `null` entre deux tours.
 */
export function phaseFlag(duration: StateDuration, start: StateStart): { phase?: number | null } {
  if (!byPhase(duration, start, start.combat)) return {};
  const combat = game.combats!.get(start.combat!) as unknown as CombatDocument | undefined;
  // Un départ donné à un autre round : sa phase n'est pas celle d'aujourd'hui.
  return { phase: combat?.started && combat.round === start.round ? currentPhase(combat) : null };
}

type Partials = { duration?: Partial<StateDuration>; start?: Partial<StateStart> };

const lasts = ({ value, expiry }: StateDuration): boolean => value !== null || expiry !== null;

/**
 * V14 : la durée et le départ d'un effet écrit sans le socle (fenêtre d'effet de Foundry, glisser, macro, autre module). Les
 * tours comptés sont ceux du combattant qui joue, comme Foundry le veut et le montre, mais le vrai : avec le système seul,
 * Foundry prend le premier de la liste. Entre deux tours, ceux du porteur.
 */
function anchored(
  actor: ActorDocument,
  duration: StateDuration,
  given?: StateStart,
): { duration: StateDuration; start: StateStart } {
  const own = currentStart(actor, duration);
  const combat = game.combats!.get(own.combat ?? '') as unknown as CombatDocument | undefined;
  const combatant = (combat && runningCombatant(combat)) ?? own.combatant;
  const start = given
    ? { ...given, combatant: given.combatant ?? own.combatant }
    : { ...own, combatant };
  return anchor(duration, start);
}

function anchorCreated(effect: EffectDocument, data: Partials): void {
  if (effect.parent?.documentName !== 'Actor') return;
  const duration = readDuration(effect);
  if (!lasts(duration)) return;
  // Un départ donné fait foi, même sans combattant (`null` : les tours du porteur) ; sinon Foundry vient d'écrire le sien.
  const given = data.start?.combatant !== undefined;
  const done =
    given && duration.units !== 'turns'
      ? { duration, start: readStart(effect) }
      : anchored(effect.parent, duration, given ? readStart(effect) : undefined);
  const flags = { [MODULE_ID]: phaseFlag(done.duration, done.start) };
  effect.updateSource(given && duration.units !== 'turns' ? { flags } : { ...done, flags });
}

/**
 * Une durée donnée à un effet qui n'en avait pas, ou redonnée en tours, se compte à partir de maintenant : Foundry la
 * compterait depuis la pose. Une durée seulement corrigée garde son départ.
 */
function anchorUpdated(effect: EffectDocument, changes: Partials): void {
  if (effect.parent?.documentName !== 'Actor' || !changes.duration || changes.start) return;
  const before = readDuration(effect);
  const { value, units, expiry } = { ...before, ...changes.duration };
  const same = value === before.value && units === before.units && expiry === before.expiry;
  if (same || !lasts({ value, units, expiry }) || (lasts(before) && units !== 'turns')) return;
  const { duration, start } = anchored(effect.parent, { value, units, expiry });
  Object.assign(changes.duration, duration);
  changes.start = start;
  const { phase } = phaseFlag(duration, start);
  if (phase !== undefined) {
    foundry.utils.setProperty(changes, `flags.${MODULE_ID}.phase`, phase);
  }
}

export function registerAnchor(): void {
  if (generation() < 14) return;
  const guard =
    (write: (effect: EffectDocument, data: Partials) => void) =>
    (effect: EffectDocument, data: Partials) => {
      try {
        write(effect, data);
      } catch (error) {
        logError(`duration of ${effect.name}`, error);
      }
    };
  hooks().on('preCreateActiveEffect', guard(anchorCreated));
  hooks().on('preUpdateActiveEffect', guard(anchorUpdated));
}
