// Une entrée du catalogue est-elle bien écrite ? Une erreur dit où, pour l'auteur du module qui l'inscrit.
import type { ActionRule, EffectTemplate } from '../api/types';
import { contributionChanges, readContributions } from '../states/contributions';
import { isStatusId } from '../states/definitions';
import { validDuration, wholeDuration } from '../states/expiry';

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isList = (value: unknown, check: (entry: unknown) => boolean) =>
  Array.isArray(value) && value.every(check);
const isAmount = (value: unknown) => typeof value === 'number' && value >= 0 && value < Infinity;

/** Une empreinte de texte, entière ou ses 12 premiers caractères au moins. */
const isPrint = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{12,64}$/.test(value);

function checkEffect(effect: unknown, fail: (what: string) => never): void {
  if (!isObject(effect)) return fail('must be an object');
  const { target, on, turnOf, status, name, value, duration, changes } =
    effect as unknown as EffectTemplate;
  if (!['self', 'targets'].includes(target)) fail('target must be self or targets');
  if (!['use', 'hit', 'graze'].includes(on)) fail('on must be use, hit or graze');
  if (turnOf !== undefined && !['self', 'origin'].includes(turnOf)) {
    fail('turnOf must be self or origin');
  }
  if (status === undefined ? !name || typeof name !== 'string' : !isStatusId(status)) {
    fail('needs a known status, or a name');
  }
  if (value !== undefined && value !== null && !isObject(value)) fail('value must be an object');
  const { partialValue } = effect as unknown as EffectTemplate;
  if (partialValue !== undefined && !isObject(partialValue)) fail('partialValue must be an object');
  if (duration !== undefined && !(isObject(duration) && validDuration(wholeDuration(duration)))) {
    fail('invalid duration');
  }
  if (changes === undefined) return;
  if (!isObject(changes) || !Object.values(changes).every((entries) => Array.isArray(entries))) {
    return fail('changes must hold lists');
  }
  readContributions(contributionChanges(changes, 14), () => fail('invalid changes'));
}

function checkStatuses(given: unknown, path: string, fail: (what: string) => never): Fields {
  if (!isObject(given)) return fail(`${path} must be an object`);
  for (const key of ['has', 'lacks']) {
    if (given[key] !== undefined && !isList(given[key], isStatusId)) {
      fail(`${path}.${key} must be a list of statuses`);
    }
  }
  return given;
}

const isOffer = (entry: unknown) =>
  isObject(entry) &&
  entry.rule === 'life.return' &&
  (entry.talent === undefined || (typeof entry.talent === 'string' && entry.talent !== ''));

/** Lève une erreur si la règle est mal écrite. */
export function checkRule(rule: unknown, path: string): asserts rule is ActionRule {
  const fail = (what: string): never => {
    throw new Error(`${path}: ${what}`);
  };
  if (!isObject(rule)) return fail('must be an object');
  const { texts, requires, allowedWhile, offers, removes, applies, movement, cost } = rule;
  if (texts !== undefined && !isList(texts, isPrint)) {
    fail('texts must be SHA-256 fingerprints (12 characters or more, lower case)');
  }
  if (requires !== undefined) {
    const { skillRank: rank, targets } = checkStatuses(requires, 'requires', fail);
    if (targets !== undefined) checkStatuses(targets, 'requires.targets', fail);
    if (
      rank !== undefined &&
      !(isObject(rank) && typeof rank.skill === 'string' && isAmount(rank.min))
    ) {
      fail('requires.skillRank needs a skill and a min');
    }
  }
  if (allowedWhile !== undefined && !isList(allowedWhile, isStatusId)) {
    fail('allowedWhile must be a list of statuses');
  }
  if (offers !== undefined && !isList(offers, isOffer)) {
    fail('offers must list { rule: life.return, talent? }');
  }
  if (
    removes !== undefined &&
    !isList(
      removes,
      (entry) =>
        isObject(entry) &&
        isStatusId(entry.status) &&
        ['self', 'targets'].includes(entry.from as string),
    )
  ) {
    fail('removes must list { status, from: self | targets }');
  }
  if (applies !== undefined) {
    if (!Array.isArray(applies)) return fail('applies must be a list');
    applies.forEach((effect, index) =>
      checkEffect(effect, (what) => fail(`applies[${index}] ${what}`)),
    );
  }
  if (movement !== undefined) {
    if (!isObject(movement)) return fail('movement must be an object');
    const { distance, mode, ask } = movement;
    if (
      !isObject(distance) ||
      !(isAmount(distance.feet) || [1, 0.5, 0.25].includes(distance.rate as number))
    ) {
      fail('movement.distance must be { feet } or { rate: 1 | 0.5 | 0.25 }');
    }
    if (mode !== undefined && !['walk', 'swim', 'fly'].includes(mode as string)) {
      fail('movement.mode must be walk, swim or fly');
    }
    if (ask !== undefined && typeof ask !== 'boolean') fail('movement.ask must be a boolean');
  }
  if (cost !== undefined) {
    if (!isObject(cost) || !['act', 'rea', 'fre', 'spe'].includes(cost.type as string)) {
      return fail('cost.type must be act, rea, fre or spe');
    }
    if (cost.value !== undefined && !isAmount(cost.value)) fail('cost.value must be a number >= 0');
  }
}
