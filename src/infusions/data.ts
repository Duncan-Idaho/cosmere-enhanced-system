// Les données d'une infusion (docs/api.md, § 11), sans Foundry : les lire, les calculer, les nommer.
import type {
  Amount,
  InfusionData,
  InfusionTarget,
  InfusionUpkeep,
  InfusionUpkeepRule,
  TalentAmount,
} from '../api/types';

export const INFUSION_TARGETS: readonly InfusionTarget[] = [
  'self',
  'character',
  'item',
  'location',
];

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Un nombre de points à infuser, reprendre ou retirer : entier, au moins 1. */
export const isPoints = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1;

export const isAmount = (value: unknown): value is Amount =>
  isPoints(value) || (isObject(value) && isText(value.ranks));

/** Un nombre, des rangs, ou des rangs pour qui a un talent. */
export function isTalentAmount(value: unknown): value is TalentAmount {
  const { talent } = (isObject(value) ? value : {}) as Fields;
  return isAmount(value) && (talent === undefined || isText(talent));
}

const FREE = ['ask', 'held', 'always'] as const;
const isFree = (value: unknown) =>
  value === undefined || (FREE as readonly unknown[]).includes(value);

/** Ce qu'un talent change à la cadence : au moins `every` ou `free`. */
export function isUpkeepRule(value: unknown): value is InfusionUpkeepRule {
  if (!isObject(value)) return false;
  const { surges, into, every, free } = value;
  const list = (given: unknown, check: (entry: unknown) => boolean) =>
    Array.isArray(given) && given.length > 0 && given.every(check);
  return (
    list(surges, isText) &&
    (into === undefined ||
      list(into, (target) => (INFUSION_TARGETS as readonly unknown[]).includes(target))) &&
    (every === undefined || isAmount(every)) &&
    isFree(free) &&
    (every !== undefined || free !== undefined)
  );
}

/** La cadence d'une pose, une fois les talents comptés : la plus lente, et la gratuité la plus large. */
export function upkeepWith(
  base: InfusionUpkeep,
  surge: string,
  target: InfusionTarget,
  talents: readonly InfusionUpkeepRule[],
  ranks: (skill: string) => number,
): InfusionUpkeep {
  const upkeep = { ...base };
  for (const { surges, into, every, free } of talents) {
    if (!surges.includes(surge) || (into && !into.includes(target))) continue;
    if (every && resolveAmount(every, ranks) > resolveAmount(upkeep.every ?? 1, ranks)) {
      upkeep.every = every;
    }
    const weight = (value: InfusionUpkeep['free']) => (value ? FREE.indexOf(value) : -1);
    if (weight(free) > weight(upkeep.free)) upkeep.free = free;
  }
  return upkeep;
}

/** Un nombre tiré des rangs, ou `without` pour qui n'a pas le talent nommé. */
export const talentAmount = (
  amount: TalentAmount,
  ranks: (skill: string) => number,
  has: (talent: string) => boolean,
  without: number,
): number =>
  typeof amount === 'object' && 'talent' in amount && !has(amount.talent)
    ? without
    : resolveAmount(amount, ranks);

export function isUpkeep(value: unknown): value is InfusionUpkeep {
  if (!isObject(value)) return false;
  const { every, units, free } = value;
  return (
    (every === undefined || isAmount(every)) &&
    (units === undefined || ['rounds', 'minutes'].includes(units as string)) &&
    isFree(free)
  );
}

/** Le drapeau `infusion` d'un effet ; `null` : absent ou illisible. */
export function readInfusionData(value: unknown): InfusionData | null {
  if (!isObject(value)) return null;
  const { id, author, surge, target, points, upkeep } = value;
  if (!isText(id) || !isText(author) || !isText(surge)) return null;
  if (!INFUSION_TARGETS.includes(target as InfusionTarget)) return null;
  if (points !== null && !isPoints(points)) return null;
  if (!isUpkeep(upkeep)) return null;
  // La zone est celle d'un lieu.
  if (value.zone !== undefined && !(isText(value.zone) && target === 'location')) return null;
  // De même la tuile, qui ne va pas avec une zone.
  if (value.tile !== undefined) {
    if (!isText(value.tile) || target !== 'location' || value.zone !== undefined) return null;
  }
  return structuredClone(value) as unknown as InfusionData;
}

/** Un nombre, ou les rangs lus au moment voulu. */
export const resolveAmount = (amount: Amount, ranks: (skill: string) => number): number =>
  typeof amount === 'number' ? amount : ranks(amount.ranks);

/**
 * L'investiture après avoir rendu des points : jamais au-dessus du maximum, et jamais en dessous de ce qu'elle est (un
 * personnage déjà au-dessus de son maximum n'y perd rien).
 */
export const credited = (value: number, max: number | null, points: number): number =>
  max === null ? value + points : Math.max(value, Math.min(value + points, max));

/** Ce que l'auteur peut encore recevoir ; `Infinity` sans maximum. */
export const room = (value: number, max: number | null): number =>
  max === null ? Infinity : Math.max(0, max - value);

/** `unknown` : la distance ne se mesure pas. */
export const rangeOf = (distance: number | null, reach: number): 'in' | 'out' | 'unknown' =>
  distance === null ? 'unknown' : distance <= reach ? 'in' : 'out';

const bracket = (points: number | null) => (points === null ? '' : ` [${points}]`);

/** Le nom de l'effet dit les points, pour qui n'a que Foundry : `Entrave [3]`. Le drapeau fait foi. */
export const infusionName = (name: string, points: number | null): string =>
  `${name}${bracket(points)}`;

/** Le nom d'un effet qui devient une infusion : un `[n]` déjà écrit à la main est remplacé. */
export const namedFor = (name: string, points: number | null): string =>
  infusionName(points === null ? name : name.replace(/ \[\d+\]$/, ''), points);

/** Le nom suit les points, tant qu'il n'a pas été changé à la main. */
export function renamed(name: string, before: number | null, after: number | null): string {
  const end = bracket(before);
  return end && name.endsWith(end) ? infusionName(name.slice(0, -end.length), after) : name;
}

/** Le nom d'une cible en plus dit les points de l'infusion d'origine : ce qui finit par `[n]` les suit. */
export const following = (name: string, points: number): string =>
  name.replace(/ \[\d+\]$/, ` [${points}]`);

/** Les rangs à garder quand l'auteur disparaît : ceux de la surge, et ceux que la cadence lit. */
export const neededRanks = ({ surge, upkeep }: InfusionData): string[] => [
  ...new Set([surge, ...(isObject(upkeep.every) ? [upkeep.every.ranks as string] : [])]),
];
