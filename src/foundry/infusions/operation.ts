// Ce qui voyage avec une écriture d'infusion : tous les clients en tirent la même annonce, et son auteur la retrouve.
import type { Infusion, InfusionChange, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { hooks } from '../environment';

export interface Mark {
  /** `null` : écriture sans annonce (l'ancien porteur d'une infusion déplacée). */
  change: InfusionChange['change'] | null;
  /** L'infusion visée. */
  id: string;
  before: Infusion | null;
  delta: number;
}

interface Marked {
  reason?: Reason;
  id?: string;
  infusion?: Mark;
  /** Le jeton créé par le socle, et non une copie. */
  created?: true;
}

/** Les options de l'écriture ; `reason` et `id` sont aussi ce que lit l'annonce des états (announce.ts). */
export const marked = (reason: Reason, id: string, infusion: Mark) => ({
  [MODULE_ID]: { reason, id, infusion } satisfies Marked,
});

export const markOf = (options: object): Marked =>
  (options as Record<string, Marked | undefined>)[MODULE_ID] ?? {};

/** Les écritures en cours chez ce client. */
const collected = new Map<string, InfusionChange[]>();

/** Joue une écriture et rend l'annonce qu'elle a faite ; `null` : un hook l'a refusée. */
export async function announced(
  reason: Reason,
  mark: Mark,
  write: (options: object) => Promise<unknown>,
): Promise<InfusionChange | null> {
  const id = foundry.utils.randomID();
  const changes: InfusionChange[] = [];
  collected.set(id, changes);
  try {
    await write(marked(reason, id, mark));
  } finally {
    collected.delete(id);
  }
  return changes[0] ?? null;
}

export function announce(change: InfusionChange, operation?: string): void {
  if (operation) collected.get(operation)?.push(change);
  hooks().callAll(`${MODULE_ID}.infusionChange`, change);
}
