// Ce que fait un objet à son usage (docs/api.md, § 7) : ce qui est écrit sur lui, puis le catalogue des modules, la
// liste intégrée, et le texte si le réglage le demande. Rien n'est écrit sur l'objet.
import type { ActionRule, CatalogApi, EffectApplication, EffectTemplate } from '../api/types';
import { BUILTIN } from '../catalog/builtin';
import { Catalog, inherited, unlinked } from '../catalog/catalog';
import { fingerprint } from '../catalog/fingerprint';
import { computeFormula, readEffects, type Resolver } from '../catalog/read-text';
import { checkRule } from '../catalog/validate';
import { MODULE_ID } from '../constants';
import { partition, type Parts, type RuleSource } from '../rules/action-use';
import { choice } from '../settings/choices';
import { readContributions } from '../states/contributions';
import { countedDuration } from '../states/expiry';
import { isValued } from '../states/values';
import { logError, resolve } from './environment';
import { maintainedBy } from './maintained';
import { changesOf, holder, readDuration, readInstance, statusesOf } from './read';
import { standsFor } from './talents';
import type { ActorDocument, EffectDocument, ItemDocument } from './types';

const catalog = new Catalog(BUILTIN);

/** Ce que l'effet rangé dans l'objet dit de lui, sous la forme d'une entrée du catalogue. */
function template(effect: EffectDocument, apply: EffectApplication): EffectTemplate {
  const [status] = statusesOf(effect);
  const duration = readDuration(effect);
  const changes = readContributions(changesOf(effect));
  return {
    ...apply,
    ...(status ? { status } : { name: effect.name }),
    ...(status && isValued(status) ? { value: readInstance(effect, status).value } : {}),
    // Des rangs ne s'écrivent que dans le drapeau : ils l'emportent.
    ...(!apply.duration && (duration.value !== null || duration.expiry) ? { duration } : {}),
    ...(Object.keys(changes).length ? { changes } : {}),
  };
}

const applicationOf = (effect: EffectDocument) =>
  effect.flags[MODULE_ID]?.apply as EffectApplication | undefined;

/** Les effets rangés dans l'objet que son usage pose : dans l'ordre des `applies` de `find`, quand `from` vaut `item`. */
export const usedEffects = (item: ItemDocument): EffectDocument[] =>
  [...(item.effects ?? [])].filter((effect) => applicationOf(effect) && !effect.transfer);

function written(item: ItemDocument): ActionRule | null {
  const flag = item.flags?.[MODULE_ID]?.action;
  const applies = usedEffects(item).map((effect) => template(effect, applicationOf(effect)!));
  if (!flag && !applies.length) return null;
  const rule = { ...(flag as object | undefined), ...(applies.length ? { applies } : {}) };
  try {
    checkRule(rule, item.uuid);
  } catch (error) {
    logError('catalog', error);
    return null;
  }
  return structuredClone(rule);
}

function resolverOf(actor: ActorDocument | null): Resolver {
  const number = (found: unknown) => {
    const value = (found as { value?: unknown } | undefined)?.value ?? found;
    return typeof value === 'number' ? value : undefined;
  };
  return {
    skill(id) {
      const skill = actor?.system.skills?.[id];
      return skill && { rank: skill.rank ?? 0, mod: number(skill.mod) ?? 0 };
    },
    data: (path) =>
      actor ? number(foundry.utils.getProperty(actor.getRollData(), path)) : undefined,
  };
}

/** Un montant écrit avec des références `@…` se calcule chez qui a l'objet. */
function computed(rule: ActionRule, resolver: Resolver): ActionRule {
  for (const { value } of rule.applies ?? []) {
    if (value && 'formula' in value && value.formula.includes('@')) {
      value.formula = computeFormula(value.formula, resolver) ?? value.formula;
    }
  }
  return rule;
}

function fromText(item: ItemDocument, resolver: Resolver): ActionRule | null {
  if (item.type !== 'action' || choice('catalogText') !== 'on') return null;
  const { description, activation, damage } = item.system;
  const rolled = activation?.type === 'skill_test' || !!damage?.formula;
  const applies = readEffects({ html: description?.value ?? '', rolled }, resolver);
  return applies.length ? { applies } : null;
}

/** Ce qui suit la règle et ce qui est seulement proposé, d'après le réglage du catalogue. */
export function partsOf(rule: ActionRule & { from: RuleSource }, item: ItemDocument): Parts {
  const announce = choice('catalogApply') === 'announce';
  const parts = partition(rule, { from: rule.from, systemId: item.system.id, announce });
  const actor = holder(item);
  for (const part of Object.values(parts) as Parts[keyof Parts][]) {
    part.applies = part.applies.filter((index) => standsFor(rule.applies![index]!, actor));
  }
  return parts;
}

/** Ce que le catalogue, la liste intégrée ou le texte disent de l'objet, sans ce qui est écrit sur lui. */
export function inheritedRule(item: ItemDocument): (ActionRule & { from: RuleSource }) | null {
  const { id, description } = item.system;
  const found = id ? catalog.find(id, description?.value ?? '') : null;
  const resolver = resolverOf(holder(item));
  if (found) {
    // Les infusions des actions du livre ne se coupent que sur la liste intégrée : un module les a voulues. L'entrée reste
    // connue même vidée : le texte ne prend pas sa place.
    const linked =
      found.from === 'module' || game.settings!.get(MODULE_ID, 'surgeActions')
        ? found
        : unlinked(found);
    return linked && { ...computed(linked, resolver), from: found.from };
  }
  const read = fromText(item, resolver);
  return read && { ...read, from: 'text' };
}

export type FoundRule = ActionRule & { from: RuleSource };

/** Ce que fait l'objet, tel qu'écrit : une durée tirée des rangs n'est pas calculée. */
export function ruleOf(item: ItemDocument): FoundRule | null {
  const own = written(item);
  if (!own) return inheritedRule(item);
  const { id, description } = item.system;
  const found = id ? catalog.find(id, description?.value ?? '') : null;
  return { ...inherited(found), ...own, from: 'item' };
}

/** La règle pour qui l'utilise : ses rangs, et le coût du moment. */
export function ruleFor(item: ItemDocument, actor: ActorDocument | null): FoundRule | null {
  const rule = ruleOf(item);
  if (!rule || !actor) return rule;
  const ranks = (skill: string) => actor.system.skills?.[skill]?.rank ?? 0;
  for (const effect of rule.applies ?? []) {
    if (effect.duration) effect.duration = countedDuration(effect.duration, ranks);
  }
  const cost = rule.maintain?.cost;
  if (cost && maintainedBy(actor, item.uuid).length) rule.cost = { ...cost };
  return rule;
}

export const catalogApi: CatalogApi = Object.freeze({
  register: (module, entries) => catalog.register(module, entries),
  fingerprint,
  find(ref) {
    const item = resolve(ref) as unknown as ItemDocument | null;
    if (item?.documentName !== 'Item') return null;
    return ruleFor(item, holder(item));
  },
} satisfies CatalogApi);
