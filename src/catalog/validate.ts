// Une entrée du catalogue est-elle bien écrite ? Une erreur dit où, pour l'auteur du module qui l'inscrit.
import type { ActionRule, EffectTemplate } from '../api/types';
import { contributionChanges, readContributions } from '../states/contributions';
import { INFUSION_TARGETS, isTalentAmount, isUpkeep, isUpkeepRule } from '../infusions/data';
import { isTileRule } from '../infusions/tiles';
import { isTokenRule } from '../infusions/tokens';
import { isEnterTest, isZoneRule } from '../infusions/zones';
import { isStatusId } from '../states/definitions';
import { countedDuration, validDuration, wholeDuration } from '../states/expiry';

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isList = (value: unknown, check: (entry: unknown) => boolean) =>
  Array.isArray(value) && value.every(check);
const isAmount = (value: unknown) => typeof value === 'number' && value >= 0 && value < Infinity;

/** Une empreinte de texte, entière ou ses 12 premiers caractères au moins. */
const isPrint = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{12,64}$/.test(value);

const isCost = (value: unknown): boolean =>
  isObject(value) &&
  ['act', 'rea', 'fre', 'spe'].includes(value.type as string) &&
  (value.value === undefined || isAmount(value.value));

/** Un nombre, ou des rangs : `{ ranks }`. */
function isDuration(duration: unknown): boolean {
  if (!isObject(duration)) return false;
  const { value } = duration;
  if (isObject(value) && (typeof value.ranks !== 'string' || !value.ranks)) return false;
  return validDuration(wholeDuration(countedDuration(duration, () => 1)));
}

function checkEffect(effect: unknown, fail: (what: string) => never): void {
  if (!isObject(effect)) return fail('must be an object');
  const { target, on, turnOf, status, name, value, duration, changes } =
    effect as unknown as EffectTemplate;
  if (!['self', 'targets'].includes(target)) fail('target must be self or targets');
  if (!['use', 'hit', 'graze', 'infuse', 'enter'].includes(on)) {
    fail('on must be use, hit, graze, infuse or enter');
  }
  const { test } = effect as unknown as EffectTemplate;
  if (on === 'enter' && target !== 'targets') fail('on enter needs target: targets');
  if (test !== undefined && (on !== 'enter' || !isEnterTest(test))) {
    fail('test must be { skill, versus }, with on: enter');
  }
  if (turnOf !== undefined && !['self', 'origin'].includes(turnOf)) {
    fail('turnOf must be self or origin');
  }
  if (status === undefined ? !name || typeof name !== 'string' : !isStatusId(status)) {
    fail('needs a known status, or a name');
  }
  if (value !== undefined && value !== null && !isObject(value)) fail('value must be an object');
  const { partialValue, talent, withoutTalent } = effect as unknown as EffectTemplate;
  for (const [key, id] of Object.entries({ talent, withoutTalent })) {
    if (id !== undefined && (typeof id !== 'string' || !id)) fail(`${key} must be a talent`);
  }
  if (partialValue !== undefined && !isObject(partialValue)) fail('partialValue must be an object');
  if (duration !== undefined && !isDuration(duration)) fail('invalid duration');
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

function checkInfusion(rule: unknown, fail: (what: string) => never): void {
  if (!isObject(rule)) return fail('infuses must be an object');
  const { surge, into, upkeep } = rule;
  if (typeof surge !== 'string' || !surge) fail('infuses.surge must be a surge');
  const known = (target: unknown) => (INFUSION_TARGETS as readonly unknown[]).includes(target);
  if (!isList(into, known) || !(into as unknown[]).length) {
    fail('infuses.into must list self, character, item or location');
  }
  if (upkeep !== undefined && !isUpkeep(upkeep)) {
    fail('infuses.upkeep must be { every?, units?: rounds | minutes, free?: always | held | ask }');
  }
  if (rule.zone !== undefined && !isZoneRule(rule.zone)) {
    fail('infuses.zone must be { feet?, scale? }, numbers > 0');
  }
  if (rule.zone !== undefined && !(into as unknown[]).includes('location')) {
    fail('infuses.zone needs location in infuses.into');
  }
  if (rule.tile !== undefined && !isTileRule(rule.tile)) fail('infuses.tile must be { img? }');
  if (rule.tile !== undefined && !(into as unknown[]).includes('location')) {
    fail('infuses.tile needs location in infuses.into');
  }
  if (rule.tile !== undefined && rule.zone !== undefined) {
    fail('infuses must have zone or tile, not both');
  }
  if (rule.token !== undefined) {
    if (!isTokenRule(rule.token)) fail('infuses.token must be { img?, solid? }');
    if ((into as unknown[]).join() !== 'character') {
      fail('infuses.token needs infuses.into to be character only');
    }
    if (rule.zone !== undefined || rule.tile !== undefined) {
      fail('infuses must have token, zone or tile, not both');
    }
  }
  for (const key of ['more', 'max']) {
    if (rule[key] !== undefined && !isTalentAmount(rule[key])) {
      fail(`infuses.${key} must be a number >= 1 or { ranks, talent? }`);
    }
  }
}

function checkReach(reach: unknown, fail: (what: string) => never): void {
  if (!isObject(reach)) return fail('infusionReach must be an object');
  const { feet, bond, surges } = reach;
  // L'un ou l'autre, jamais les deux.
  if ((feet === undefined) === (bond === undefined) || !isAmount(feet ?? bond)) {
    fail('infusionReach must be { feet } or { bond }, a number >= 0');
  }
  if (surges !== undefined && !isList(surges, (id) => typeof id === 'string' && id !== '')) {
    fail('infusionReach.surges must be a list of surges');
  }
}

/** Lève une erreur si la règle est mal écrite. */
export function checkRule(rule: unknown, path: string): asserts rule is ActionRule {
  const fail = (what: string): never => {
    throw new Error(`${path}: ${what}`);
  };
  if (!isObject(rule)) return fail('must be an object');
  const {
    texts,
    requires,
    allowedWhile,
    offers,
    removes,
    applies,
    movement,
    infuses,
    recovers,
    infusionReach,
    infusionUpkeep,
    cost,
    maintain,
  } = rule;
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
        ['self', 'targets'].includes(entry.from as string) &&
        (entry.by === undefined || (typeof entry.by === 'string' && entry.by !== '')),
    )
  ) {
    fail('removes must list { status, from: self | targets, by? }');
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
  if (infuses !== undefined) checkInfusion(infuses, fail);
  const zoned = isObject(infuses) && infuses.zone !== undefined;
  if (!zoned && Array.isArray(applies) && applies.some((effect) => effect?.on === 'enter')) {
    fail('applies on enter needs infuses.zone');
  }
  if (recovers !== undefined && typeof recovers !== 'boolean') fail('recovers must be a boolean');
  if (infusionReach !== undefined) checkReach(infusionReach, fail);
  if (infusionUpkeep !== undefined && !isUpkeepRule(infusionUpkeep)) {
    fail('infusionUpkeep must be { surges, into?, every?, free? }, with every or free');
  }
  if (maintain !== undefined) {
    if (!isObject(maintain)) return fail('maintain must be { cost? }');
    if (maintain.cost !== undefined && !isCost(maintain.cost)) {
      fail('maintain.cost must be { type: act | rea | fre | spe, value? }');
    }
  }
  if (cost !== undefined) {
    if (!isObject(cost) || !['act', 'rea', 'fre', 'spe'].includes(cost.type as string)) {
      return fail('cost.type must be act, rea, fre or spe');
    }
    if (cost.value !== undefined && !isAmount(cost.value)) fail('cost.value must be a number >= 0');
  }
}
