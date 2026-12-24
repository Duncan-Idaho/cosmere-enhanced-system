// La file du MJ actif, sans Foundry (docs/api.md, § 5) : chaque étape y passe en entier avant la suivante. D'abord les
// règles du socle, dans leur ordre ; puis les travaux inscrits par les autres modules, dans l'ordre d'inscription,
// chacun attendu ; enfin l'annonce `cosmere-enhanced-system.turn`.
import type { TurnEvent, TurnHandler, TurnStep } from '../api/types';

export interface QueueEnvironment {
  /** Les règles du socle pour cette étape, et tout ce qu'elles ont déclenché : résolue quand tout est réglé. */
  rules(event: TurnEvent): Promise<void>;
  announce(event: TurnEvent): void;
  logError(context: string, error: unknown): void;
  /** Au-delà, un travail inscrit est abandonné : la file ne reste pas bloquée. En millisecondes. */
  timeout: number;
}

export interface TurnQueue {
  on(step: TurnStep, id: string, handler: TurnHandler): () => void;
  /** Met une étape en file ; résolue quand elle est réglée. */
  push(event: TurnEvent): Promise<void>;
  /** Comme `push`, mais une étape déjà vue (même rencontre, round, combattant, tour) est ignorée : rend faux. */
  signal(event: TurnEvent): Promise<boolean>;
  settled(combat?: string): Promise<void>;
  /** La rencontre est finie et réglée : on l'oublie. */
  forget(combat: string): void;
}

const keyOf = ({ step, combat, round, combatant, speed }: TurnEvent) =>
  [combat, step, round, combatant ?? '', speed ?? ''].join('|');

export function createQueue(environment: QueueEnvironment): TurnQueue {
  const handlers = new Map<TurnStep, Map<string, TurnHandler>>();
  /** Par rencontre : la dernière étape en file, et les étapes vues. */
  const tails = new Map<string, Promise<void>>();
  const seen = new Map<string, Set<string>>();

  async function guarded(context: string, task: () => void | Promise<void>, timeout?: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const done = Promise.resolve().then(task);
      await (timeout === undefined
        ? done
        : Promise.race([
            done,
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => reject(new Error(`timeout after ${timeout} ms`)), timeout);
            }),
          ]));
    } catch (error) {
      environment.logError(context, error);
    } finally {
      clearTimeout(timer);
    }
  }

  async function settle(event: TurnEvent): Promise<void> {
    await guarded(`rules of ${event.step}`, () => environment.rules(event));
    for (const [id, handler] of [...(handlers.get(event.step) ?? [])]) {
      await guarded(`${event.step} handler ${id}`, () => handler(event), environment.timeout);
    }
    await guarded(`${event.step} announcement`, () => environment.announce(event));
  }

  function push(event: TurnEvent): Promise<void> {
    const { combat } = event;
    if (!seen.has(combat)) seen.set(combat, new Set());
    seen.get(combat)!.add(keyOf(event));
    const tail = (tails.get(combat) ?? Promise.resolve()).then(() => settle(event));
    tails.set(combat, tail);
    return tail;
  }

  return {
    on(step, id, handler) {
      if (!handlers.has(step)) handlers.set(step, new Map());
      const list = handlers.get(step)!;
      list.set(id, handler);
      return () => {
        if (list.get(id) === handler) list.delete(id);
      };
    },
    push,
    async signal(event) {
      if (seen.get(event.combat)?.has(keyOf(event))) return false;
      await push(event);
      return true;
    },
    async settled(combat) {
      const pending = () => (combat ? [tails.get(combat)] : [...tails.values()]);
      let last: unknown[] = [];
      // Une étape peut en mettre une autre en file.
      for (let now = pending(); now.some((tail, index) => tail !== last[index]); now = pending()) {
        last = now;
        await Promise.all(now);
      }
    },
    forget(combat) {
      tails.delete(combat);
      seen.delete(combat);
    },
  };
}
