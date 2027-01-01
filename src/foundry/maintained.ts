// Les effets qu'une action maintient sur son auteur (docs/api.md, § 7) : les lire.
import { MODULE_ID } from '../constants';
import { inLastRound } from '../states/expiry';
import { resolve } from './environment';
import { readDuration, readStart } from './read';
import { combatFor } from './start';
import type { ActorDocument, EffectDocument } from './types';

export const isMaintained = (effect: EffectDocument): boolean =>
  effect.flags[MODULE_ID]?.maintain === true;

/**
 * Ceux que cette action prolonge si on la réutilise. Posé avant la rencontre, un effet n'est pas compté sur elle : il est
 * refait, pas prolongé.
 */
export function maintainedBy(actor: ActorDocument, item: string): EffectDocument[] {
  const posed = [...actor.effects].filter(
    (effect) => isMaintained(effect) && effect.origin === item && effect.active,
  );
  if (!posed.length) return [];
  const combat = combatFor(actor)?.id ?? null;
  return posed.filter(
    (effect) => readDuration(effect).value !== null && readStart(effect).combat === combat,
  );
}

/** Mort ou Unconscious, il ne décide rien. */
export const canDecide = (actor: ActorDocument): boolean =>
  ['dead', 'unconscious'].every((status) => !actor.statuses.has(status));

/** L'action existe encore, et son auteur peut l'utiliser. */
export const canMaintain = (actor: ActorDocument, effect: EffectDocument): boolean =>
  isMaintained(effect) && canDecide(actor) && !!effect.origin && !!resolve(effect.origin);

/** Ceux dont ce round est le dernier : à maintenir pendant ce tour, ou jamais. */
export const endingIn = (actor: ActorDocument, combat: string, round: number): EffectDocument[] =>
  [...actor.effects].filter(
    (effect) =>
      effect.active &&
      canMaintain(actor, effect) &&
      inLastRound(readDuration(effect), readStart(effect), combat, round),
  );
