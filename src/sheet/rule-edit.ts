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
}

export function entriesOf({ requires, removes }: ActionRule): Entry[] {
  const of = (kind: EntryKind, statuses: StatusId[] = []) =>
    statuses.map((status) => ({ kind, status }));
  return [
    ...of('has', requires?.has),
    ...of('lacks', requires?.lacks),
    ...of('targetHas', requires?.targets?.has),
    ...of('targetLacks', requires?.targets?.lacks),
    ...(removes ?? []).map(({ status, from }) => ({
      kind: from === 'self' ? ('removeSelf' as const) : ('removeTargets' as const),
      status,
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
  const removes = [
    ...statuses('removeSelf').map((status) => ({ status, from: 'self' as const })),
    ...statuses('removeTargets').map((status) => ({ status, from: 'targets' as const })),
  ];
  const next: ActionFlag = { ...flag, requires, removes };
  if (!requires) delete next.requires;
  if (!removes.length) delete next.removes;
  return next;
}

type Rank = NonNullable<NonNullable<ActionRule['requires']>['skillRank']>;

export function addEntry(flag: ActionFlag, entry: Entry): ActionFlag {
  return rebuilt(flag, [...entriesOf(flag), entry], flag.requires?.skillRank);
}

export function removeEntry(flag: ActionFlag, { kind, status }: Entry): ActionFlag {
  const entries = entriesOf(flag).filter((e) => e.kind !== kind || e.status !== status);
  return rebuilt(flag, entries, flag.requires?.skillRank);
}

/** `null` : plus de rang exigé. */
export function setRank(flag: ActionFlag, rank: Rank | null): ActionFlag {
  return rebuilt(flag, entriesOf(flag), rank ?? undefined);
}

/** Ce qu'on recopie d'une règle héritée sur l'objet : tout, sauf les effets, rangés à part. */
export function flagOf(rule: ActionRule): ActionFlag {
  const { removes, requires, movement, infuses, recovers, infusionReach, infusionUpkeep, cost } =
    rule;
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
    }) ?? {},
  );
}
