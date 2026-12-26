// La donnée calculée d'un personnage (docs/api.md, § 4), à partir de ce que disent ses effets : fonctions pures.
import type {
  ActionsAnswer,
  ActorData,
  Contributions,
  CostModifier,
  EffectContributions,
  Modifier,
  MovementMode,
  RollModifier,
  Source,
  SpeedAnswer,
  StatusId,
  UsableAnswer,
} from '../api/types';
import type { ContributionName } from '../states/contributions';
import { DEFINITIONS } from '../states/definitions';

export const MODES = ['walk', 'swim', 'fly'] as const satisfies readonly MovementMode[];

/** Un effet appliqué au personnage, réduit à ce qui compte ici. */
export interface AppliedEffect {
  uuid: string;
  name: string;
  /** Le nom de l'objet qui le porte ; `null` s'il est sur le personnage. */
  item: string | null;
  statuses: StatusId[];
  level: number;
  /** Porte le numéro de définition : ses changements font foi. Sinon, la définition courante s'y ajoute. */
  defined: boolean;
  own: Contributions;
  /** Identifiant de ce qui n'est pas un état : `stance:<system.id>`. */
  key?: string;
}

/** Traduit une clé, avec ses variables ; rend tel quel un texte qui n'est pas une clé. */
export type Translate = (key: string, data?: Record<string, string>) => string;

interface Entry<N extends ContributionName> {
  value: EffectContributions[N];
  status: StatusId | undefined;
  effect: AppliedEffect;
}

function entriesOf<N extends ContributionName>(effect: AppliedEffect, name: N): Entry<N>[] {
  const own = (effect.own[name] ?? []) as EffectContributions[N][];
  if (effect.defined) {
    const status = effect.statuses.length === 1 ? effect.statuses[0] : undefined;
    return own.map((value) => ({ value, status, effect }));
  }
  const entries: Entry<N>[] = effect.statuses.flatMap((status) =>
    ((DEFINITIONS[status].changes[name] ?? []) as EffectContributions[N][]).map((value) => ({
      value,
      status,
      effect,
    })),
  );
  // Écrit à la main comme la définition : une seule fois.
  const written = new Set(entries.map(({ value }) => canonical(value)));
  return [
    ...entries,
    ...own
      .filter((value) => !written.has(canonical(value)))
      .map((value) => ({ value, status: undefined, effect })),
  ];
}

const canonical = (value: object) => JSON.stringify(Object.entries(value).sort());

const collect = <N extends ContributionName>(effects: AppliedEffect[], name: N): Entry<N>[] =>
  effects.flatMap((effect) => entriesOf(effect, name));

/** Un état présent deux fois ne donne pas deux avantages ; seul ce qui dépend du niveau s'additionne. */
function once<N extends ContributionName>(entries: Entry<N>[]): Entry<N>[] {
  const seen = new Set<string>();
  return entries.filter(({ value, status }) => {
    if (!status || 'perLevel' in value) return true;
    const key = `${status} ${canonical(value)}`;
    return !seen.has(key) && !!seen.add(key);
  });
}

function sourceOf({ effect, status }: Entry<ContributionName>, t: Translate): Source {
  const { uuid, name, item } = effect;
  const label = item && item !== name ? t('CES.Source.Item', { effect: name, item }) : name;
  return { uuid, label: caption(label), ...(status ? { status } : {}) };
}

/** Un libellé sert de légende à un terme de jet, où un crochet casse la formule : « Exhausted (-2) ». */
const caption = (text: string) => text.replaceAll('[', '(').replaceAll(']', ')');

const explain = (source: Source, text: string, t: Translate) =>
  caption(t('CES.Source.Explained', { source: source.label, text }));

/** `state:prone`, `effect:<uuid>` ; un suffixe distingue les entrées suivantes de même origine. */
function identifiers() {
  const counts = new Map<string, number>();
  return ({ status, effect }: Entry<ContributionName>) => {
    const named = status ? `state:${status}` : effect.key;
    const base = named ?? `effect:${effect.uuid}`;
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    return named && !count ? base : `${base}:${count}`;
  };
}

function rolls(effects: AppliedEffect[], name: 'rolls' | 'grants', t: Translate): RollModifier[] {
  const id = identifiers();
  return once(collect(effects, name)).map((entry) => {
    const { perLevel, ...data } = entry.value;
    if (perLevel && data.value !== undefined) data.value *= entry.effect.level;
    if (data.text) data.text = t(data.text);
    const source = sourceOf(entry, t);
    const label = data.text ? explain(source, data.text, t) : source.label;
    return { ...data, id: id(entry), source, label };
  });
}

function costs(effects: AppliedEffect[], t: Translate): CostModifier[] {
  const id = identifiers();
  return once(collect(effects, 'costs')).map((entry) => {
    const source = sourceOf(entry, t);
    return { ...entry.value, id: id(entry), source, label: source.label };
  });
}

function speed(
  effects: AppliedEffect[],
  mode: MovementMode,
  system: number,
  t: Translate,
): SpeedAnswer {
  const entries = collect(effects, 'speed').filter(
    ({ value }) => value.modes?.includes(mode) ?? true,
  );
  const has = (kind: string) => entries.some(({ value }) => value.kind === kind);
  const movement = has('none') ? 'none' : has('fixedOnly') ? 'fixedOnly' : 'normal';
  // Divisée une seule fois, arrondie au pied supérieur, comme les modules d'origine.
  const value = movement === 'normal' ? (has('half') ? Math.ceil(system / 2) : system) : 0;
  return {
    value: Math.max(0, value),
    system,
    movement,
    modifiers: entries.map((entry) => {
      const source = sourceOf(entry, t);
      return { source, label: explain(source, t(`CES.Speed.${entry.value.kind}`), t) };
    }),
  };
}

function actions(effects: AppliedEffect[], t: Translate): ActionsAnswer {
  const entries = collect(effects, 'actions');
  const most = (field: 'actionsLost' | 'reactionsLost') =>
    Math.max(0, ...entries.map(({ value }) => value[field] ?? 0));
  const lists = entries.flatMap(({ value }) => (value.only ? [value.only] : []));
  return {
    // Les pertes ne se cumulent pas : Stunned et Surprised ensemble coûtent 2 actions, pas 3.
    actionsLost: most('actionsLost'),
    reactionsLost: most('reactionsLost'),
    fastTurn: entries.every(({ value }) => value.fastTurn !== false),
    only: lists.length
      ? lists.reduce((common, list) => common.filter((action) => list.includes(action)))
      : null,
    modifiers: entries.map((entry): Modifier => {
      const { actionsLost, reactionsLost, fastTurn, only } = entry.value;
      const text = [
        ...(actionsLost ? [t('CES.Actions.Lost', { count: String(actionsLost) })] : []),
        ...(reactionsLost
          ? [t('CES.Actions.ReactionsLost', { count: String(reactionsLost) })]
          : []),
        ...(fastTurn === false ? [t('CES.Actions.NoFastTurn')] : []),
        ...(only ? [t('CES.Actions.Only')] : []),
      ].join(', ');
      const source = sourceOf(entry, t);
      return { source, label: explain(source, text, t) };
    }),
  };
}

/** `speeds` : la vitesse que donne le système, par mode. */
export function computeActorData(
  effects: AppliedEffect[],
  speeds: Record<MovementMode, number>,
  t: Translate,
): ActorData {
  return {
    rolls: rolls(effects, 'rolls', t),
    grants: rolls(effects, 'grants', t),
    costs: costs(effects, t),
    speed: Object.fromEntries(
      MODES.map((mode) => [mode, speed(effects, mode, speeds[mode], t)]),
    ) as Record<MovementMode, SpeedAnswer>,
    actions: actions(effects, t),
  };
}

/**
 * Ce que les états permettent d'une action, désignée par son empreinte (`null` : elle n'a pas d'identifiant). `despite` :
 * les états malgré lesquels elle se dit permise.
 */
export function computeUsable(
  effects: AppliedEffect[],
  action: string | null,
  despite: readonly StatusId[],
  t: Translate,
): UsableAnswer {
  for (const entry of collect(effects, 'actions')) {
    const { only } = entry.value;
    if (!only || (action !== null && only.includes(action))) continue;
    const statuses = entry.status ? [entry.status] : entry.effect.statuses;
    if (statuses.some((status) => despite.includes(status))) continue;
    const source = sourceOf(entry, t);
    return { allowed: false, by: { source, label: explain(source, t('CES.Actions.Only'), t) } };
  }
  return { allowed: true, by: null };
}
