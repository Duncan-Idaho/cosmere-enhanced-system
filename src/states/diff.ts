// Ce qui a changé dans les états d'un personnage entre deux relevés : fonctions pures.
import type { StateChange, StateInstance } from '../api/types';

/** Un relevé : chaque état de chaque effet, par « UUID de l'effet, état ». */
export type Snapshot = ReadonlyMap<string, StateInstance>;

export const snapshotOf = (instances: Iterable<StateInstance>): Snapshot =>
  new Map([...instances].map((instance) => [`${instance.effect} ${instance.status}`, instance]));

export type StateDifference = Pick<
  StateChange,
  'status' | 'change' | 'before' | 'after' | 'wasActive' | 'isActive'
>;

function kind(before: StateInstance, after: StateInstance): StateChange['change'] | null {
  if (before.active !== after.active) return after.active ? 'resumed' : 'suspended';
  if (before.level !== after.level) return 'level';
  if (JSON.stringify(before.value) !== JSON.stringify(after.value)) return 'value';
  return null;
}

export function diffStates(before: Snapshot, after: Snapshot): StateDifference[] {
  const isActive = (snapshot: Snapshot, status: string) =>
    [...snapshot.values()].some((instance) => instance.status === status && instance.active);
  const changes: StateDifference[] = [];
  const add = (
    change: StateChange['change'],
    old: StateInstance | null,
    current: StateInstance | null,
  ) => {
    const { status } = (old ?? current)!;
    changes.push({
      status,
      change,
      before: old,
      after: current,
      wasActive: isActive(before, status),
      isActive: isActive(after, status),
    });
  };
  for (const [key, old] of before) {
    const current = after.get(key);
    if (!current) add('removed', old, null);
    else {
      const change = kind(old, current);
      if (change) add(change, old, current);
    }
  }
  for (const [key, current] of after) if (!before.has(key)) add('applied', null, current);
  return changes;
}
