// Lire les états d'un personnage dans ses effets, d'où qu'ils viennent.
import type {
  StateDuration,
  StateInstance,
  StateStart,
  StateSummary,
  StatusId,
} from '../api/types';
import { MODULE_ID } from '../constants';
import type { AppliedEffect } from '../data/compute';
import { type EffectChange, readContributions } from '../states/contributions';
import { DEFINITIONS, isStatusId, STATUS_IDS } from '../states/definitions';
import { readValue } from '../states/values';
import { generation, resolve, vocabulary } from './environment';
import type { ActorDocument, EffectDocument } from './types';

const flagsOf = (effect: EffectDocument) => effect.flags[MODULE_ID] ?? {};

export const changesOf = (effect: EffectDocument): EffectChange[] =>
  effect.system.changes ?? effect.changes ?? [];

export const statusesOf = (effect: EffectDocument): StatusId[] =>
  [...effect.statuses].filter(isStatusId);

/** Le personnage que l'effet modifie ; `null` pour un effet rangé dans un objet, ou hors d'un personnage. */
export function affectedActor(effect: EffectDocument): ActorDocument | null {
  const { parent } = effect;
  if (parent?.documentName !== 'Item') return parent;
  return effect.transfer ? holder(parent) : null;
}

export function holder(item: { parent: EffectDocument['parent'] }): ActorDocument | null {
  let { parent } = item;
  while (parent?.documentName === 'Item') parent = parent.parent;
  return parent;
}

const NO_DURATION: StateDuration = { value: null, units: 'seconds', expiry: null };
export const NO_START: StateStart = {
  combat: null,
  combatant: null,
  round: null,
  turn: null,
  time: null,
};

const pick = <T extends object>(defaults: T, given: Partial<T> | null | undefined): T =>
  Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [key, given?.[key as keyof T] ?? value]),
  ) as T;

/** V14 : les champs natifs, tels qu'enregistrés ; V13 : les mêmes données dans les drapeaux du socle. */
export function readDuration(effect: EffectDocument): StateDuration {
  const { duration } =
    generation() < 14 ? (flagsOf(effect) as object as typeof effect._source) : effect._source;
  return pick(NO_DURATION, duration);
}

export function readStart(effect: EffectDocument): StateStart {
  const { start } =
    generation() < 14 ? (flagsOf(effect) as object as typeof effect._source) : effect._source;
  return pick(NO_START, start);
}

/** La phase où « N rounds » ont commencé (drapeau `phase`, `phaseFlag` de start.ts). */
export const readPhase = (effect: EffectDocument): number | null => {
  const { phase } = flagsOf(effect);
  return typeof phase === 'number' ? phase : null;
};

export function readOrigin(effect: EffectDocument): StateInstance['origin'] {
  const uuid = effect.origin;
  return uuid ? { uuid, name: resolve(uuid, effect)?.name ?? uuid } : null;
}

export function readInstance(effect: EffectDocument, status: StatusId): StateInstance {
  const parent = effect.parent!;
  const onActor = parent.documentName === 'Actor';
  return {
    status,
    effect: effect.uuid,
    label: effect.name,
    carrier: { type: onActor ? 'actor' : 'item', uuid: parent.uuid, name: parent.name },
    origin: readOrigin(effect),
    level: DEFINITIONS[status].stackable ? (effect.system.stacks ?? 1) : 1,
    value: readValue(
      status,
      { name: effect.name, flag: flagsOf(effect).value, changes: changesOf(effect) },
      vocabulary(),
    ),
    duration: readDuration(effect),
    start: readStart(effect),
    active: effect.active,
    removable: onActor,
  };
}

export function summarize(actor: ActorDocument, status: StatusId): StateSummary {
  const instances = [...actor.allApplicableEffects()]
    .filter((effect) => effect.statuses.has(status))
    .map((effect) => readInstance(effect, status));
  const active = instances.filter((instance) => instance.active);
  return {
    status,
    active: active.length > 0,
    level: active.reduce((sum, { level }) => sum + level, 0),
    instances,
  };
}

export const listStates = (actor: ActorDocument): StateSummary[] => {
  const present = new Set([...actor.allApplicableEffects()].flatMap(statusesOf));
  return STATUS_IDS.filter((status) => present.has(status)).map((status) =>
    summarize(actor, status),
  );
};

/** Les valeurs illisibles déjà signalées : l'acteur est préparé souvent. */
const reported = new Set<string>();

export function appliedEffects(actor: ActorDocument): AppliedEffect[] {
  return [...actor.allApplicableEffects()]
    .filter((effect) => effect.active)
    .map((effect) => ({
      uuid: effect.uuid,
      name: effect.name,
      item: effect.parent?.documentName === 'Item' ? effect.parent.name : null,
      statuses: statusesOf(effect),
      level: effect.system.stacks ?? 1,
      defined: flagsOf(effect).definition !== undefined,
      own: readContributions(changesOf(effect), ({ key, value }) => {
        const text = `${effect.uuid} ${key}: ${JSON.stringify(value)}`;
        if (reported.has(text)) return;
        reported.add(text);
        console.warn(`${MODULE_ID} | invalid effect change ignored: ${text}`);
      }),
    }));
}

export const healthOf = (actor: ActorDocument): number => actor.system.resources?.hea?.value ?? 0;

export const setHealth = (actor: ActorDocument, value: number): Promise<unknown> =>
  actor.update({ 'system.resources.hea.value': value });
