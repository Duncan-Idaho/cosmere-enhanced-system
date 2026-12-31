// Les tours dans Foundry (docs/api.md, § 5) : chaque client suit les étapes de chaque rencontre (turns/detect.ts), et le
// MJ actif les règle une à une dans sa file (turns/queue.ts) : règles du socle, travaux des autres modules, annonce.
import type { Ref, TurnEvent, TurnsApi, TurnStep } from '../api/types';
import { MODULE_ID } from '../constants';
import { turnPhase } from '../states/expiry';
import { type CombatSeen, createTracker, type Step, type Tracker } from '../turns/detect';
import { createQueue } from '../turns/queue';
import { config, hooks, isAuthor, logError } from './environment';
import { noGM } from './no-gm';
import { rulesSettled } from './rules';
import type { ActorDocument, CombatantDocument, CombatDocument } from './types';

const QUERY = `${MODULE_ID}.turns`;
const SYSTEM = 'cosmere-rpg';

/** Ce qu'une règle du socle reçoit pour une étape : l'annonce, et les documents qu'elle désigne. */
export interface StepContext {
  event: TurnEvent;
  /** La rencontre ; à `combatEnd` elle est déjà supprimée, ses données restent lisibles. */
  combat: CombatDocument;
  combatant: CombatantDocument | null;
  actor: ActorDocument | null;
  /** Un suivi tient-il le tour ? Sinon (système seul), un tour ne finit que quand le suivant commence. */
  tracked: boolean;
}

export type StepRule = (context: StepContext) => Promise<void>;

/** Ce qu'une règle reçoit d'une rencontre supprimée sans avoir été lancée : elle n'a pas d'étape. */
export type DiscardRule = (context: Pick<StepContext, 'combat'>) => Promise<void>;
export type JoinRule = (combatant: CombatantDocument) => void;

const stepRules = new Map<TurnStep, StepRule[]>();
const discardRules: DiscardRule[] = [];
const joinRules: JoinRule[] = [];
const contexts = new WeakMap<TurnEvent, StepContext>();
const trackers = new Map<string, Tracker>();

/** Ce qui se dit quand une rencontre avance sans MJ, chez qui l'a fait avancer. */
export type UnplayedRule = (combat: CombatDocument) => Promise<void>;
const unplayedRules: UnplayedRule[] = [];

export function onUnplayed(rule: UnplayedRule): void {
  unplayedRules.push(rule);
}

function unplayed(combat: CombatDocument | null | undefined): void {
  if (!noGM() || !combat?.started) return;
  for (const rule of unplayedRules) {
    void rule(combat).catch((error: unknown) => logError('rule of an unplayed combat', error));
  }
}

/** Inscrit des règles du socle dans une étape : jouées dans l'ordre d'inscription, avant les travaux des modules. */
export function onStep(step: TurnStep, ...rules: StepRule[]): void {
  stepRules.set(step, [...(stepRules.get(step) ?? []), ...rules]);
}

/** Inscrit des règles pour une rencontre supprimée sans avoir été lancée : hors file, sans annonce. */
export function onDiscard(...rules: DiscardRule[]): void {
  discardRules.push(...rules);
}

/** Inscrit une règle pour un combattant qui rejoint une rencontre, lancée ou non : ce n'est pas une étape. */
export function onJoin(rule: JoinRule): void {
  joinRules.push(rule);
}

const isActiveGM = () => game.users!.activeGM?.isSelf === true;

const queue = createQueue({
  async rules(event) {
    const context = contexts.get(event);
    if (!context) return;
    for (const rule of stepRules.get(event.step) ?? []) {
      try {
        await rule(context);
      } catch (error) {
        logError(`rule of ${event.step}`, error);
      }
    }
    // Ce que les règles ont déclenché à leur tour (des dégâts font tomber à 0) est réglé avant l'annonce.
    await rulesSettled();
  },
  announce: (event) => void hooks().callAll(`${MODULE_ID}.turn`, event),
  logError,
  timeout: 30_000,
});

const seenOf = (combat: CombatDocument): CombatSeen => ({
  started: combat.started,
  round: combat.round,
  turn: combat.turn,
});

function trackerOf(combat: CombatDocument): Tracker {
  let tracker = trackers.get(combat.id);
  if (!tracker) {
    tracker = createTracker(seenOf(combat));
    trackers.set(combat.id, tracker);
  }
  return tracker;
}

const speedOf = (value: unknown): TurnEvent['speed'] =>
  value === 'fast' || value === 'slow' ? value : null;

function build(combat: CombatDocument, { step, round, combatant: id, speed }: Step): TurnEvent {
  const combatant = id ? (combat.combatants.get(id) ?? null) : null;
  const actor = combatant?.actor ?? null;
  const event: TurnEvent = {
    step,
    combat: combat.id,
    round,
    combatant: id,
    actor: actor?.uuid ?? null,
    token: combatant?.token?.uuid ?? null,
    speed: speed === undefined ? speedOf(combatant?.turnSpeed) : speed,
    boss: combatant?.isBoss === true,
  };
  const tracked = trackers.get(combat.id)?.tracked() === true;
  contexts.set(event, { event, combat, combatant, actor, tracked });
  return event;
}

/** Les étapes vues chez ce client : le MJ actif les met en file. */
function emit(combat: CombatDocument, steps: Step[]): void {
  if (!isActiveGM()) return;
  for (const step of steps) void queue.push(build(combat, step));
  if (steps.at(-1)?.step === 'combatEnd') {
    void queue.settled(combat.id).then(() => queue.forget(combat.id));
  }
}

interface CombatantChange {
  flags?: Record<string, { activated?: boolean; bossFastActivated?: boolean } | undefined>;
}

/** Système seul : le tour joué, quand il se lit. Un boss a une seule ligne pour ses deux tours. */
function activatedSpeed(combatant: CombatantDocument, fast: boolean): TurnEvent['speed'] {
  if (!combatant.isBoss) return speedOf(combatant.turnSpeed);
  if (fast) return 'fast';
  // Le système 3.1.2 écrit le même drapeau pour les deux tours : sans tour rapide relevé, on ne sait pas lequel c'est.
  return combatant.bossFastActivated ? 'slow' : null;
}

export function watchTurns(): void {
  const { on } = hooks();
  on('ready', () => {
    for (const combat of game.combats as unknown as Iterable<CombatDocument>) trackerOf(combat);
  });
  on('createCombat', (combat: CombatDocument) => void trackerOf(combat));
  on('createCombatant', (combatant: CombatantDocument) => {
    for (const rule of joinRules) rule(combatant);
  });
  on('updateCombat', (combat: CombatDocument, _data: object, _options: object, user: string) => {
    if (isAuthor(user)) unplayed(combat);
    emit(combat, trackerOf(combat).combat(seenOf(combat)));
  });
  on('combatTurnChange', (combat: CombatDocument, prior: never, current: never) =>
    emit(combat, trackerOf(combat).turnChange(seenOf(combat), prior, current)),
  );
  on(
    'updateCombatant',
    (
      combatant: CombatantDocument & { parent: CombatDocument | null },
      change: CombatantChange,
      _options: object,
      user: string,
    ) => {
      const combat = combatant.parent;
      if (isAuthor(user)) unplayed(combat);
      const flags = change.flags?.[SYSTEM];
      const fast = flags?.bossFastActivated === true;
      if (!combat || !(fast || flags?.activated === true)) return;
      const speed = activatedSpeed(combatant, fast);
      emit(combat, trackerOf(combat).activated(seenOf(combat), combatant.id, speed));
    },
  );
  on('deleteCombat', (combat: CombatDocument) => {
    const steps = trackerOf(combat).ended(seenOf(combat), combat.combatant?.id ?? null);
    emit(combat, steps);
    trackers.delete(combat.id);
    if (steps.length || !isActiveGM()) return;
    for (const rule of discardRules) {
      void rule({ combat }).catch((error: unknown) =>
        logError('rule of a discarded combat', error),
      );
    }
  });
}

/** Le combattant dont c'est le tour, quel que soit le suivi ; `null` entre deux tours, ou si rien ne le dit. */
export function runningCombatant(combat: CombatDocument): string | null {
  const tracker = trackers.get(combat.id);
  const current = tracker?.current()?.combatant;
  if (current) return current;
  // Page rechargée pendant un tour : seul un suivi qui tient `combat.turn` le dit encore.
  return (tracker?.tracked() && combat.turn !== null && combat.combatant?.id) || null;
}

/** La phase du tour de ce combattant (states/expiry.ts). `speed` : celle du tour, quand elle est relevée. */
export const phaseOf = (combatant: CombatantDocument, speed: string | null | undefined): number =>
  turnPhase(
    combatant.actor?.type === 'character',
    speed === undefined ? combatant.turnSpeed : speed,
  );

/** La phase du tour en cours ; `null` entre deux tours. */
export function currentPhase(combat: CombatDocument): number | null {
  const combatant = combat.combatants.get(runningCombatant(combat) ?? '');
  if (!combatant) return null;
  const current = trackers.get(combat.id)?.current();
  return phaseOf(combatant, current?.speed);
}

type Query =
  | { type: 'settled'; combat: string | null }
  | { type: 'signal'; event: Parameters<TurnsApi['signal']>[0] };

const idOf = (ref: Ref): string => (typeof ref === 'string' ? ref : ref.uuid).split('.').pop()!;

const combatOf = (id: string | null | undefined) =>
  (id ? game.combats!.get(id) : game.combat) as unknown as CombatDocument | null | undefined;

function askGM<T>(query: Query, otherwise: T): Promise<T> {
  const gm = game.users!.activeGM as unknown as {
    query(name: string, data: object, options: object): Promise<T>;
  } | null;
  return gm ? gm.query(QUERY, query, { timeout: 60_000 }) : Promise.resolve(otherwise);
}

async function settled(combat: string | null): Promise<void> {
  // Les règles que les gestes de ce client ont déclenchées, d'abord.
  await rulesSettled();
  if (!isActiveGM()) return askGM({ type: 'settled', combat }, undefined);
  await queue.settled(combat ?? undefined);
  await rulesSettled();
}

async function signal(given: Parameters<TurnsApi['signal']>[0]): Promise<void> {
  if (!isActiveGM()) {
    unplayed(combatOf(given.combat));
    return askGM({ type: 'signal', event: given }, undefined);
  }
  const combat = combatOf(given.combat);
  if (!combat) return;
  const { step, round, combatant, speed } = given;
  const event = build(combat, { step, round, combatant, speed });
  if (await queue.signal(event)) trackerOf(combat).signalled({ step, round, combatant, speed });
}

const STEPS: readonly TurnStep[] = [
  'combatStart',
  'roundStart',
  'turnStart',
  'turnEnd',
  'roundEnd',
  'combatEnd',
];

const api: TurnsApi = {
  on(step, id, handler) {
    if (!STEPS.includes(step)) throw new Error(`${MODULE_ID} | unknown turn step: ${String(step)}`);
    return queue.on(step, id, handler);
  },
  settled: (combat) => settled(combat ? idOf(combat) : null),
  signal,
  current(ref) {
    const combat = combatOf(ref ? idOf(ref) : null);
    const turn = combat && trackers.get(combat.id)?.current();
    if (!combat || !turn) return null;
    return build(combat, { step: 'turnStart', round: combat.round, ...turn });
  },
};
export const turnsApi = Object.freeze(api);

export function registerTurnsQuery(): void {
  config().queries[QUERY] = async (query: Query) => {
    if (!isActiveGM()) return;
    try {
      if (query?.type === 'settled') await settled(query.combat);
      else if (query?.type === 'signal' && STEPS.includes(query.event?.step)) {
        await signal(query.event);
      }
    } catch (error) {
      logError('turns query', error);
      throw error;
    }
  };
}
