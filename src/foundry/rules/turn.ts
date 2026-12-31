// Les règles du socle à chaque étape d'un tour ou d'une rencontre, dans leur ordre (docs/api.md, § 5) : tout ce qui
// suit la rencontre s'inscrit ici, pour que l'ordre se lise en un endroit.
import { endBracedWithCombat } from '../braced-end';
import { expireInCombat } from '../expiry';
import { settleWaiting } from '../infusions/later';
import { healAtTurnStart } from '../infusions/heal';
import { forgetUpkeep, upkeepAtRoundEnd, upkeepAtTurnStart } from '../infusions/upkeep';
import { restInjured, restInjuredAtTurnEnd, surpriseInjured } from '../injury-surprised';
import { endStanceWithCombat } from '../stance-end';
import { onDiscard, onStep, onUnplayed, phaseOf, type StepContext } from '../turns';
import { afflictedAtTurnEnd, registerAfflicted } from './afflicted';
import { refillAtCombatStart, refillAtTurnStart, registerEmpowered } from './empowered';
import { endSurprised, noteSurprised, registerSurprised } from './surprised';
import { alertUnplayed } from './unplayed';

/**
 * Les effets dont la durée nomme cette étape finissent : sur tous les personnages de la rencontre, car la fin d'un
 * état peut se compter sur le tour de qui l'a posé.
 */
async function expireStep({ event, combat, combatant }: StepContext): Promise<void> {
  const { step, combatant: id, round, speed } = event;
  const phase = combatant && phaseOf(combatant, speed);
  await expireInCombat(step, { combat, combatant: id, round, phase });
}

export function registerTurnRules(): void {
  registerSurprised();
  registerAfflicted();
  registerEmpowered();
  onUnplayed(alertUnplayed);

  onStep('combatStart', surpriseInjured, expireStep, refillAtCombatStart);
  onStep('roundStart', expireStep);
  onStep('roundEnd', settleWaiting, restInjured, expireStep, upkeepAtRoundEnd);
  // Une dépense que le tour d'avant a laissée en attente (fin de tour non vue), d'abord.
  // Le malus de vitesse d'après s'être relevé finit ici, avant que le tour ne soit compté.
  // Les infusions dépensent après Empowered : son investiture pleine paie celles qui puisent en lui.
  // Le soin vient après : une infusion que la dépense vient de finir ne soigne plus.
  onStep(
    'turnStart',
    settleWaiting,
    expireStep,
    noteSurprised,
    refillAtTurnStart,
    upkeepAtTurnStart,
    healAtTurnStart,
  );
  // Afflicted agit encore au dernier tour d'un effet qui finit avec lui.
  onStep(
    'turnEnd',
    settleWaiting,
    endSurprised,
    restInjuredAtTurnEnd,
    afflictedAtTurnEnd,
    expireStep,
  );
  onStep(
    'combatEnd',
    settleWaiting,
    restInjured,
    expireStep,
    endBracedWithCombat,
    endStanceWithCombat,
    forgetUpkeep,
  );
  // Une rencontre jamais lancée n'a pas d'étape : ce qui s'y est posé finit quand même avec elle.
  onDiscard(restInjured, endBracedWithCombat, endStanceWithCombat);
}
