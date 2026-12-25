// Les règles du socle à chaque étape d'un tour ou d'une rencontre, dans leur ordre (docs/api.md, § 5) : tout ce qui
// suit la rencontre s'inscrit ici, pour que l'ordre se lise en un endroit.
import { endBracedWithCombat } from '../braced-end';
import { expire } from '../expiry';
import { restInjured, restInjuredAtTurnEnd, surpriseInjured } from '../injury-surprised';
import { endStanceWithCombat } from '../stance-end';
import { onDiscard, onStep, type StepContext } from '../turns';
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

export function registerTurnRules(): void {
  registerSurprised();
  registerAfflicted();
  registerEmpowered();

  onStep('combatStart', surpriseInjured, expireStep, refillAtCombatStart);
  onStep('roundStart', expireStep);
  onStep('roundEnd', restInjured, expireStep);
  // Le malus de vitesse d'après s'être relevé finit ici, avant que le tour ne soit compté.
  onStep('turnStart', expireStep, noteSurprised, refillAtTurnStart);
  // Afflicted agit encore au dernier tour d'un effet qui finit avec lui.
  onStep('turnEnd', endSurprised, restInjuredAtTurnEnd, afflictedAtTurnEnd, expireStep);
  onStep('combatEnd', restInjured, expireStep, endBracedWithCombat, endStanceWithCombat);
  // Une rencontre jamais lancée n'a pas d'étape : ce qui s'y est posé finit quand même avec elle.
  onDiscard(restInjured, endBracedWithCombat, endStanceWithCombat);
}
