// L'accès typé aux globales de Foundry et du système que les types publics ne décrivent pas, ou mal.
import type { Ref } from '../api/types';
import { MODULE_ID } from '../constants';
import type { Vocabulary } from '../states/values';
import type { ActorDocument, EffectDocument, StatusEffect, TokenDocument } from './types';

interface Labelled {
  label: string;
}

interface Config {
  statusEffects: Iterable<StatusEffect> & { push(status: StatusEffect): unknown };
  queries: Record<string, (data: never) => unknown>;
  ActiveEffect: {
    documentClass: EffectClass;
    expiryEvents?: Record<string, string>;
    /** V14 : ce que Foundry fait d'un effet expiré (`update` : il le garde, marqué). */
    expiryAction?: string;
  };
  Actor: { documentClass: { prototype: ActorDocument } };
  COSMERE: { attributes: Record<string, Labelled>; damageTypes: Record<string, Labelled> };
}

export interface EffectClass {
  prototype: object;
  /** V14 : les effets à durée que Foundry suit. */
  registry?: Iterable<EffectDocument> & {
    refresh(event: string, context?: object): Promise<void>;
  };
  fromStatusEffect(
    status: string,
    options?: object,
  ): Promise<{ toObject(): Record<string, unknown> }>;
}

export const config = () => CONFIG as unknown as Config;

export const generation = (): number => game.release!.generation;

type Handler = (...args: never[]) => void;
interface Hooking {
  on(name: string, handler: Handler): number;
  once(name: string, handler: Handler): number;
  callAll(name: string, ...args: unknown[]): boolean;
}

/**
 * Des hooks que les types ne connaissent pas. Les méthodes restent liées à `Hooks` : Foundry les refuse détachées (champs
 * privés), et `const { on } = hooks()` arrêtait le démarrage du module.
 */
export const hooks = (): Hooking => {
  const all = Hooks as unknown as Hooking;
  return {
    on: (name, handler) => all.on(name, handler),
    once: (name, handler) => all.once(name, handler),
    callAll: (name, ...args) => all.callAll(name, ...args),
  };
};

export function translate(key: string, data?: Record<string, string>): string {
  return data ? game.i18n!.format(key, data) : game.i18n!.localize(key);
}

const labels = (entries: Record<string, Labelled>) =>
  Object.fromEntries(Object.entries(entries).map(([id, { label }]) => [id, translate(label)]));

export const vocabulary = (): Vocabulary => ({
  attributes: labels(config().COSMERE.attributes),
  damageTypes: labels(config().COSMERE.damageTypes),
});

interface Found {
  documentName?: string;
  uuid?: string;
  name?: string | null;
}

/** Le document d'un UUID, ou l'entrée d'index d'un compendium ; `null` s'il n'existe pas. */
export function resolve(ref: Ref, relative?: object): Found | null {
  if (typeof ref !== 'string') return ref;
  try {
    const find = foundry.utils.fromUuidSync as unknown as (
      uuid: string,
      options?: object,
    ) => Found | null;
    return find(ref, relative ? { relative } : {});
  } catch {
    return null;
  }
}

/** Le personnage que désigne une référence : lui-même, ou celui d'un jeton. */
export function actorOf(ref: Ref): ActorDocument {
  const found = resolve(ref) as unknown as ActorDocument | TokenDocument | null;
  const actor = found?.documentName === 'Token' ? found.actor : found;
  if (actor?.documentName !== 'Actor') {
    throw new Error(`${MODULE_ID} | not an actor: ${typeof ref === 'string' ? ref : ref.uuid}`);
  }
  return actor;
}

/**
 * Ce client a-t-il fait ce changement, vu de tous ? C'est à lui, et à lui seul, d'en déclencher la suite, même quand
 * plusieurs joueurs possèdent le personnage.
 */
export const isAuthor = (user: string): boolean => user === game.user!.id;

export function logError(context: string, error: unknown): void {
  console.error(`${MODULE_ID} | ${context}`, error);
}
