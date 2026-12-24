// Les règles du socle à chaque étape d'un tour, dans leur ordre (docs/api.md, § 5). Les règles des autres sous-issues
// s'ajoutent à la suite par `onStep`, depuis leur fichier.
import type { TurnStep } from '../../api/types';
import { expire } from '../expiry';
import { onStep, type StepContext } from '../turns';
import type { ActorDocument } from '../types';
import { afflictedAtTurnEnd, registerAfflicted } from './afflicted';
import { refillAtCombatStart, refillAtTurnStart, registerEmpowered } from './empowered';
import { endSurprised, noteSurprised, registerSurprised } from './surprised';

/**
 * Les effets dont la durée nomme cette étape finissent : sur tous les personnages de la rencontre, car la fin d'un
 * état peut se compter sur le tour de qui l'a posé.
 */
async function expireStep({ event, combat }: StepContext): Promise<void> {
  const actors = [...combat.combatants].flatMap(({ actor }) => (actor ? [actor] : []));
  await expire(actors as ActorDocument[], event.step, { combat, combatant: event.combatant });
}

const EXPIRING: readonly TurnStep[] = ['roundStart', 'roundEnd', 'combatEnd'];

export function registerTurnRules(): void {
  registerSurprised();
  registerAfflicted();
  registerEmpowered();

  onStep('combatStart', expireStep, refillAtCombatStart);
  for (const step of EXPIRING) onStep(step, expireStep);
  // Le malus de vitesse d'après s'être relevé finit ici, avant que le tour ne soit compté.
  onStep('turnStart', expireStep, noteSurprised, refillAtTurnStart);
  // Afflicted agit encore au dernier tour d'un effet qui finit avec lui.
  onStep('turnEnd', endSurprised, afflictedAtTurnEnd, expireStep);
}
