// Publier la donnée calculée dans les données préparées du personnage, en mémoire (docs/api.md, § 4).
import type { ActorData, MovementMode, SpeedAnswer } from '../api/types';
import { MODULE_ID } from '../constants';
import { computeActorData, MODES } from '../data/compute';
import { ruleMode } from '../rules/automation';
import { automation } from '../settings/settings';
import { config, logError, translate } from './environment';
import { appliedEffects } from './read';
import { activateStanceEffect, stanceEffect } from './stance';
import type { ActorDocument, Rate } from './types';

/** Ce que `speed.net` a écrit dans une vitesse : une préparation sans relecture des données repart de l'original. */
const corrected = new WeakMap<Rate, { field: 'derived' | 'override'; from: number; to: number }>();

function restoreRate(rate: Rate): void {
  const done = corrected.get(rate);
  if (done && rate[done.field] === done.to) rate[done.field] = done.from;
  corrected.delete(rate);
}

/** La valeur du système est un accesseur (base + bonus) : c'est la base en vigueur qui porte la correction. */
function writeRate(rate: Rate, { value, system }: SpeedAnswer): void {
  if (value === system) return;
  const field = rate.useOverride ? 'override' : 'derived';
  const from = rate[field] ?? 0;
  const to = value - rate.bonus;
  rate[field] = to;
  corrected.set(rate, { field, from, to });
}

export function publish(actor: ActorDocument): ActorData {
  const rates = MODES.map((mode) => [mode, actor.system.movement?.[mode]?.rate] as const);
  for (const [, rate] of rates) if (rate) restoreRate(rate);
  const speeds = Object.fromEntries(
    rates.map(([mode, rate]) => [mode, rate?.value ?? 0]),
  ) as Record<MovementMode, number>;
  const effects = appliedEffects(actor);
  const stance = stanceEffect(actor);
  const data = computeActorData(stance ? [...effects, stance] : effects, speeds, translate);
  actor.flags[MODULE_ID] = { ...actor.flags[MODULE_ID], ...data };
  if (ruleMode(automation(), 'speed.net') === 'auto') {
    for (const [mode, rate] of rates) if (rate) writeRate(rate, data.speed[mode]);
  }
  return data;
}

/** La donnée publiée, refaite si elle manque. */
export function actorData(actor: ActorDocument): ActorData {
  const { rolls, grants, costs, speed, actions } = (actor.flags[MODULE_ID] ??
    {}) as unknown as Partial<ActorData>;
  return rolls && grants && costs && speed && actions
    ? { rolls, grants, costs, speed, actions }
    : publish(actor);
}

/** Enveloppe la préparation de l'acteur : après le système, et en V14 après la dernière phase des effets. */
export function wrapPreparation(prepared: (actor: ActorDocument) => void): void {
  const prototype = config().Actor.documentClass.prototype;
  const prepareData = prototype.prepareData;
  prototype.prepareData = function (this: ActorDocument) {
    try {
      activateStanceEffect(this, ruleMode(automation(), 'action.use') === 'auto');
    } catch (error) {
      logError(`stance of ${this.name}`, error);
    }
    prepareData.call(this);
    try {
      publish(this);
      prepared(this);
    } catch (error) {
      logError(`data of ${this.name}`, error);
    }
  };
}

/** Le réglage des règles a changé : la vitesse des personnages en dépend. */
export function refreshActors(): void {
  const actors = new Set<ActorDocument>(game.actors as unknown as Iterable<ActorDocument>);
  for (const token of canvas?.tokens?.placeables ?? []) {
    const actor = token.actor as unknown as ActorDocument | null;
    if (actor) actors.add(actor);
  }
  for (const actor of actors) {
    actor.reset();
    actor.render(false);
  }
}
