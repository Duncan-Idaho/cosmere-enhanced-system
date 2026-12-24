// Des événements de Foundry aux étapes d'un tour, sans Foundry (docs/api.md, § 1 et § 5). Deux façons de mener les
// tours : un suivi qui tient `combat.turn` (Advanced Encounters : `null` entre deux tours), ou le système seul, où
// prendre son tour n'écrit qu'un drapeau et où un tour finit quand le suivant commence, quand le round change ou quand
// la rencontre finit.
import type { TurnStep } from '../api/types';

/** Ce qu'on lit de la rencontre au moment de l'événement. */
export interface CombatSeen {
  started: boolean;
  round: number;
  turn: number | null;
}

/** Un état de la rencontre, tel que `combatTurnChange` le donne. */
export interface TurnState {
  round: number;
  turn: number | null;
  combatantId: string | null;
}

export interface Step {
  step: TurnStep;
  round: number;
  combatant: string | null;
  /** Système seul : le tour joué, relevé quand il commence (`null` : les deux tours d'un boss ne se distinguent pas). */
  speed?: Speed;
}

export type Speed = 'fast' | 'slow' | null;

export interface CurrentTurn {
  combatant: string;
  speed?: Speed;
}

export interface Tracker {
  /** La rencontre a changé (`updateCombat`) : début de rencontre, changement de round. */
  combat(seen: CombatSeen): Step[];
  /** `combatTurnChange`. */
  turnChange(seen: CombatSeen, prior: TurnState, current: TurnState): Step[];
  /** Système seul : un combattant prend son tour (drapeau « a joué »). */
  activated(seen: CombatSeen, combatant: string, speed?: Speed): Step[];
  /** La rencontre est supprimée. `combatant` : celui que la rencontre dit en cours. */
  ended(seen: CombatSeen, combatant: string | null): Step[];
  /** Le tour en cours, ou `null` entre deux tours. */
  current(): CurrentTurn | null;
  /** Un tour signalé par un module qui mène les tours à sa façon. */
  signalled(step: Step): void;
  /** Un suivi tient-il `combat.turn` ? */
  tracked(): boolean;
}

/**
 * `seen` : la rencontre telle qu'elle est quand on commence à la suivre (créée, ou déjà en cours au chargement) ; ce
 * qu'elle a déjà vécu n'est pas rejoué.
 */
export function createTracker(seen: CombatSeen): Tracker {
  let started = seen.started;
  let round = seen.round;
  /** Un suivi tient `combat.turn` : ses changements disent les tours, le drapeau « a joué » ne compte plus. */
  let tracked = seen.started && seen.turn === null;
  let current: CurrentTurn | null = null;

  const end = (steps: Step[]) => {
    if (!current) return;
    steps.push({ step: 'turnEnd', round, ...current });
    current = null;
  };
  const begin = (steps: Step[], turn: CurrentTurn) => {
    current = turn;
    steps.push({ step: 'turnStart', round, ...turn });
  };

  /** Début de rencontre et changement de round : lus avant tout événement, leur ordre d'arrivée varie d'un client à l'autre. */
  function sync(now: CombatSeen): Step[] {
    const steps: Step[] = [];
    if (now.started && now.turn === null) tracked = true;
    if (!started && now.started) {
      started = true;
      round = now.round;
      steps.push(
        { step: 'combatStart', round, combatant: null },
        { step: 'roundStart', round, combatant: null },
      );
    } else if (started && now.round > round) {
      end(steps);
      steps.push({ step: 'roundEnd', round, combatant: null });
      round = now.round;
      steps.push({ step: 'roundStart', round, combatant: null });
    } else if (started && now.round < round) {
      // Retour en arrière du MJ : rien n'est rejoué.
      round = now.round;
      current = null;
    }
    return steps;
  }

  return {
    combat: sync,
    turnChange(now, prior, next) {
      const steps = sync(now);
      // Avec le système seul, `turn` ne bouge pas à l'intérieur d'un round.
      if (prior.round === next.round && prior.turn !== next.turn) tracked = true;
      if (!tracked || !started) return steps;
      const taken = now.turn === null ? null : next.combatantId;
      if (current ? current.combatant === taken : prior.combatantId === taken) return steps;
      if (!current && prior.combatantId && prior.round === round) {
        // Tour commencé avant qu'on suive la rencontre (rechargement).
        current = { combatant: prior.combatantId };
      }
      end(steps);
      if (taken) begin(steps, { combatant: taken });
      return steps;
    },
    activated(now, combatant, speed) {
      const steps = sync(now);
      if (tracked || !started) return steps;
      end(steps);
      begin(steps, speed === undefined ? { combatant } : { combatant, speed });
      return steps;
    },
    ended(now, combatant) {
      const steps: Step[] = [];
      if (!started) return steps;
      if (!current && tracked && now.turn !== null && combatant) current = { combatant };
      end(steps);
      steps.push({ step: 'combatEnd', round, combatant: null });
      started = false;
      return steps;
    },
    current: () => current,
    tracked: () => tracked,
    signalled({ step, combatant, speed }) {
      if (step === 'turnStart' && combatant) {
        current = speed === undefined ? { combatant } : { combatant, speed };
      }
      if (step === 'turnEnd' && current?.combatant === combatant) current = null;
    },
  };
}
