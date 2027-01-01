// Ce que la section écrit dans le drapeau `action` d'un objet : « exige » et « retire ». Sans Foundry ; le drapeau n'est
// jamais modifié sur place, et les champs que la section ne montre pas sont gardés.
import type { ActionRule, ItemFlags, StatusId } from '../api/types';

export type ActionFlag = NonNullable<ItemFlags['action']>;

/** Une ligne de la liste des conditions, telle qu'on la choisit. */
export const ENTRY_KINDS = [
  'has',
  'lacks',
  'targetHas',
  'targetLacks',
  'removeSelf',
  'removeTargets',
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export interface Entry {
  kind: EntryKind;
  status: StatusId;
  /** D'un retrait : seulement l'état posé par cette action. */
  by?: string;
}

export function entriesOf({ requires, removes }: ActionRule): Entry[] {
  const of = (kind: EntryKind, statuses: StatusId[] = []) =>
    statuses.map((status) => ({ kind, status }));
  return [
    ...of('has', requires?.has),
    ...of('lacks', requires?.lacks),
    ...of('targetHas', requires?.targets?.has),
    ...of('targetLacks', requires?.targets?.lacks),
    ...(removes ?? []).map(({ status, from, by }) => ({
      kind: from === 'self' ? ('removeSelf' as const) : ('removeTargets' as const),
      status,
      ...(by ? { by } : {}),
    })),
  ];
}

/** Sans les clés dont il ne reste rien : `requires: {}` ne dit rien. */
function pruned<T extends object>(data: T): T | undefined {
  const kept = Object.entries(data).filter(
    ([, value]) => value !== undefined && !(Array.isArray(value) && !value.length),
  );
  return kept.length ? (Object.fromEntries(kept) as T) : undefined;
}

const sameEntry = (a: Entry, b: Entry): boolean =>
  a.kind === b.kind && a.status === b.status && a.by === b.by;

function rebuilt(flag: ActionFlag, entries: Entry[], rank: Rank | undefined): ActionFlag {
  const statuses = (kind: EntryKind) => [
    ...new Set(entries.filter((entry) => entry.kind === kind).map(({ status }) => status)),
  ];
  const targets = pruned({ has: statuses('targetHas'), lacks: statuses('targetLacks') });
  const requires = pruned({
    has: statuses('has'),
    lacks: statuses('lacks'),
    skillRank: rank,
    targets,
  });
  const removed = (kind: EntryKind, from: 'self' | 'targets') => {
    const own = entries.filter((entry) => entry.kind === kind);
    return own
      .filter((entry, index) => own.findIndex((other) => sameEntry(entry, other)) === index)
      .map(({ status, by }) => ({ status, from, ...(by ? { by } : {}) }));
  };
  const removes = [...removed('removeSelf', 'self'), ...removed('removeTargets', 'targets')];
  const next: ActionFlag = { ...flag, requires, removes };
  if (!requires) delete next.requires;
  if (!removes.length) delete next.removes;
  return next;
}

type Rank = NonNullable<NonNullable<ActionRule['requires']>['skillRank']>;

export function addEntry(flag: ActionFlag, entry: Entry): ActionFlag {
  return rebuilt(flag, [...entriesOf(flag), entry], flag.requires?.skillRank);
}

export function removeEntry(flag: ActionFlag, entry: Entry): ActionFlag {
  const entries = entriesOf(flag).filter((other) => !sameEntry(other, entry));
  return rebuilt(flag, entries, flag.requires?.skillRank);
}

/** `null` : plus de rang exigé. */
export function setRank(flag: ActionFlag, rank: Rank | null): ActionFlag {
  return rebuilt(flag, entriesOf(flag), rank ?? undefined);
}

/** Ce qu'on recopie d'une règle héritée sur l'objet : tout, sauf les effets, rangés à part. */
export function flagOf(rule: ActionRule): ActionFlag {
  const {
    removes,
    requires,
    movement,
    infuses,
    recovers,
    infusionReach,
    infusionUpkeep,
    cost,
    maintain,
  } = rule;
  return structuredClone(
    pruned({
      removes,
      requires,
      movement,
      infuses,
      recovers,
      infusionReach,
      infusionUpkeep,
      cost,
      maintain,
    }) ?? {},
  );
}
