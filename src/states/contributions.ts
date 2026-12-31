// Les changements d'un effet qui parlent au socle : les écrire dans un effet, les relire, les valider.
import type { Contributions, EffectContributions, RollScope } from '../api/types';
import { MODULE_ID } from '../constants';

export type ContributionName = keyof EffectContributions;

const PREFIX = `flags.${MODULE_ID}.`;
export const CONTRIBUTION_NAMES = [
  'rolls',
  'grants',
  'costs',
  'speed',
  'actions',
  'healing',
] as const;

/** Un changement tel que Foundry le range : `mode` en V13, `type` en V14. */
export interface EffectChange {
  key: string;
  value: unknown;
  mode?: number;
  type?: string;
}

/** `CONST.ACTIVE_EFFECT_MODES.ADD`. */
const ADD = 2;

/** Un changement « Ajouter », à la forme de la génération : du texte en V13, une valeur typée en V14. */
export function addChange(generation: number, key: string, value: unknown): EffectChange {
  return generation < 14
    ? { key, mode: ADD, value: typeof value === 'string' ? value : JSON.stringify(value) }
    : { key, type: 'add', value: structuredClone(value) };
}

export function contributionChanges(
  contributions: Contributions,
  generation: number,
): EffectChange[] {
  return CONTRIBUTION_NAMES.flatMap((name) =>
    (contributions[name] ?? []).map((value) => addChange(generation, PREFIX + name, value)),
  );
}

/** Le nom de la donnée du socle que vise cette clé, ou `null`. */
export function contributionName(key: string): ContributionName | null {
  if (!key.startsWith(PREFIX)) return null;
  const name = key.slice(PREFIX.length);
  return (CONTRIBUTION_NAMES as readonly string[]).includes(name)
    ? (name as ContributionName)
    : null;
}

type Fields = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const isNumber: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const isText: Check = (value) => typeof value === 'string' && value !== '';
const isTexts: Check = (value) => Array.isArray(value) && value.every(isText);
const oneOf =
  (...values: unknown[]): Check =>
  (value) =>
    values.includes(value);

const SCOPE: Record<keyof RollScope, Check> = {
  skills: isTexts,
  attributes: isTexts,
  attack: oneOf(true, 'melee', 'ranged'),
  items: isTexts,
  reach: oneOf(true),
};
const NUMERIC = ['bonus', 'penalty', 'opportunity', 'complication'];
const ROLL = {
  ...SCOPE,
  kind: oneOf('advantage', 'disadvantage', 'note', ...NUMERIC),
  value: isNumber,
  perLevel: oneOf(true),
  die: oneOf('d20', 'plot', 'damage'),
  anyTarget: oneOf(true),
  text: isText,
};
const validRoll = (data: Fields) =>
  data.kind !== undefined && (!NUMERIC.includes(data.kind as string) || data.value !== undefined);

const RULES: Record<
  ContributionName,
  { fields: Record<string, Check>; valid(data: Fields): boolean }
> = {
  rolls: { fields: ROLL, valid: validRoll },
  grants: { fields: ROLL, valid: validRoll },
  costs: {
    fields: { resource: isText, delta: isNumber, items: isTexts, last: oneOf(true) },
    valid: (data) => data.resource !== undefined && data.delta !== undefined,
  },
  speed: {
    fields: {
      kind: oneOf('half', 'fixedOnly', 'none'),
      modes: (value) =>
        Array.isArray(value) && value.every((mode) => ['walk', 'swim', 'fly'].includes(mode)),
    },
    valid: (data) => data.kind !== undefined,
  },
  actions: {
    fields: {
      actionsLost: isNumber,
      reactionsLost: isNumber,
      fastTurn: oneOf(false),
      only: isTexts,
    },
    valid: (data) => Object.keys(data).length > 0,
  },
  healing: { fields: { formula: isText }, valid: (data) => data.formula !== undefined },
};

/** L'entrée, ses champs connus seulement ; `null` si l'un d'eux est invalide ou s'il en manque un. */
function validate(name: ContributionName, value: unknown): Fields | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { fields, valid } = RULES[name];
  const data: Fields = {};
  for (const [field, check] of Object.entries(fields)) {
    const given = (value as Fields)[field];
    if (given === undefined) continue;
    if (!check(given)) return null;
    data[field] = given;
  }
  return valid(data) ? data : null;
}

function parse(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

/** Les changements d'un effet, lus : une entrée ou une liste d'entrées par changement. */
export function readContributions(
  changes: Iterable<EffectChange>,
  invalid: (change: EffectChange) => void = () => {},
): Contributions {
  const found: Record<string, Fields[]> = {};
  for (const change of changes) {
    const name = contributionName(change.key ?? '');
    if (!name) continue;
    const value = parse(change.value);
    const entries = (Array.isArray(value) ? value : [value]).map((entry) => validate(name, entry));
    if (!entries.length || entries.includes(null)) invalid(change);
    for (const entry of entries) if (entry) (found[name] ??= []).push(entry);
  }
  return found as Contributions;
}
