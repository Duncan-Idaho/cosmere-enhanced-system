// Le moment de la pose d'un effet : la rencontre, et le combattant dont les tours comptent pour sa fin.
import type { ExpiryEvent, StateDuration, StateStart } from '../api/types';
import { countInRounds, nthTurn, type Seating } from '../states/turn-count';
import { generation, hooks, logError } from './environment';
import { readDuration, readStart } from './read';
import { runningCombatant } from './turns';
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

/** La rencontre en cours du personnage ; à défaut, celle qui est affichée. */
export function combatFor(actor: ActorDocument): CombatDocument | undefined {
  const all = [game.combat, ...game.combats!] as unknown as (CombatDocument | null)[];
  const combats = all.filter((combat) => combat?.started) as CombatDocument[];
  return combats.find((combat) => seatsOf(combat, actor.uuid).length > 0) ?? combats[0];
}

/**
 * La rencontre, le round, le tour en cours et le combattant du personnage. V14 : des deux tours d'un boss, celui que
 * l'événement `expiry` verra arriver le premier.
 */
export function currentStart(actor: ActorDocument, expiry: ExpiryEvent | null = null): StateStart {
  const combat = combatFor(actor);
  const first = combat && seatsOf(combat, actor.uuid)[0]?.id;
  const next =
    combat && generation() >= 14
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
 * V14 : une durée comptée en tours d'un combattant, rangée en rounds sur le bon tour (states/turn-count.ts). Rien ne change
 * hors rencontre, ni en V13.
 */
export function anchor<S extends StateStart>(
  duration: StateDuration,
  start: S,
): { duration: StateDuration; start: S } {
  const combat = (start.combat && game.combats!.get(start.combat)) as unknown as
    CombatDocument | undefined;
  if (generation() < 14 || !combat?.started || start.round !== combat.round) {
    return { duration, start };
  }
  const actor = start.combatant ? combat.combatants.get(start.combatant)?.actor?.uuid : undefined;
  return countInRounds(duration, start, seatingOf(combat, actor));
}

/** V14 : la même chose pour un effet créé sans le socle (glissé, écrit par une macro ou un autre module). */
function anchorCreated(effect: EffectDocument): void {
  if (effect.parent?.documentName !== 'Actor') return;
  const before = readDuration(effect);
  if (before.units !== 'turns' || before.value === null) return;
  const own = currentStart(effect.parent, before.expiry);
  const given = readStart(effect);
  const start = given.combatant ? given : { ...given, combatant: own.combatant };
  const anchored = anchor(before, start);
  if (anchored.duration === before) return;
  const { value, units } = anchored.duration;
  effect.updateSource({
    duration: { value, units },
    start: { combatant: anchored.start.combatant },
  });
}

export function registerAnchor(): void {
  if (generation() < 14) return;
  hooks().on('preCreateActiveEffect', (effect: EffectDocument) => {
    try {
      anchorCreated(effect);
    } catch (error) {
      logError(`duration of ${effect.name}`, error);
    }
  });
}
