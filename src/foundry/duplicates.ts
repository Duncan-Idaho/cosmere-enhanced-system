// L'effet qu'une action d'un livre porte et que sa propre macro active ou coupe à chaque usage, quand les états du socle
// donnent le même bonus (docs/api.md, § 7) : il est suspendu en mémoire (`isSuppressed`, que Foundry lit pour savoir si
// un effet agit). Rien n'est écrit sur l'objet ; sans le socle, l'effet agit de nouveau comme avant.
import type { ActionRule } from '../api/types';
import { MODULE_ID } from '../constants';
import { ruleMode } from '../rules/automation';
import type { RuleSource } from '../rules/action-use';
import { duplicated, onlyBonuses } from '../rules/duplicates';
import { type Bonus, outdone } from '../infusions/healing';
import { automation } from '../settings/settings';
import { catalogApi, partsOf } from './catalog';
import { config, hooks, isAuthor, logError } from './environment';
import { readInfusion } from './infusions/read';
import { changesOf, holder } from './read';
import type { ActorDocument, EffectDocument, ItemDocument } from './types';

type Rule = ActionRule & { from: RuleSource };

/** Drapeau interne du personnage : les effets actifs que des états déjà posés ont remplacés, par `clé`. */
const FLAG = 'replaced';
const keyOf = (item: ItemDocument, effect: EffectDocument) => `${item.id}-${effect.id}`;
const marksOf = (actor: ActorDocument) =>
  (actor.flags[MODULE_ID]?.[FLAG] ?? {}) as Record<string, boolean | undefined>;

interface Duplicate {
  actor: ActorDocument;
  item: ItemDocument;
  rule: Rule;
  /** Les rangs, dans `applies`, des états qui donnent la même chose. */
  states: number[];
}

function duplicateOf(effect: EffectDocument): Duplicate | null {
  const item = effect.parent;
  if (item?.documentName !== 'Item' || !effect.transfer) return null;
  const changes = changesOf(effect);
  if (!onlyBonuses(changes)) return null;
  const actor = holder(item);
  const rule = actor && (catalogApi.find(item as never) as Rule | null);
  // Ce que l'auteur a écrit sur l'objet, il l'a écrit avec cet effet sous les yeux.
  if (!rule || rule.from === 'item') return null;
  const states = duplicated(changes, rule.applies);
  return states && { actor, item, rule, states };
}

/** En auto, l'usage pose ces états sans clic : l'effet n'a jamais à agir. */
function automatic({ item, rule, states }: Duplicate): boolean {
  if (ruleMode(automation(), 'action.use') !== 'auto') return false;
  const { applies } = partsOf(rule, item).follow;
  return states.every((index) => applies.includes(index));
}

/** Le personnage porte un de ces états, posé par cette action. */
function carried({ actor, item, rule, states }: Duplicate): boolean {
  const { applies = [] } = rule;
  return [...actor.effects].some(
    (posed) =>
      posed.active &&
      posed.origin === item.uuid &&
      states.some(
        (index) =>
          posed.statuses.has(applies[index]!.status!) &&
          duplicated(changesOf(posed), [applies[index]!]) !== null,
      ),
  );
}

function replaced(effect: EffectDocument): boolean {
  const found = duplicateOf(effect);
  if (!found) return false;
  const { actor, item } = found;
  return marksOf(actor)[keyOf(item, effect)] === true || automatic(found) || carried(found);
}

/**
 * En manuel, l'effet a agi depuis l'usage, jusqu'au clic qui pose les états. Il est noté comme remplacé, pour ne pas
 * revenir quand ils finissent ; la note tombe quand la macro du livre le coupe.
 */
export async function markReplaced(item: ItemDocument, actor: ActorDocument): Promise<void> {
  const marks = [...(item.effects ?? [])].flatMap((effect) => {
    if (effect.disabled) return [];
    const found = duplicateOf(effect);
    if (!found || automatic(found) || !carried(found)) return [];
    return marksOf(actor)[keyOf(item, effect)] ? [] : [[keyOf(item, effect), true] as const];
  });
  if (marks.length) {
    await actor.update({ flags: { [MODULE_ID]: { [FLAG]: Object.fromEntries(marks) } } });
  }
}

const DEFENSE = /^system\.defenses\.[^.]+\.bonus$/;
/** `CONST.ACTIVE_EFFECT_MODES.ADD`. */
const ADD = 2;

/** L'infusion qui n'ajoute qu'à une défense, et combien ; `null` : elle fait autre chose. */
function bonusOf(effect: EffectDocument): Bonus | null {
  const infusion = effect.disabled ? null : readInfusion(effect);
  const [change, ...others] = infusion ? changesOf(effect) : [];
  if (!infusion || !change || others.length || !DEFENSE.test(change.key)) return null;
  if (change.type !== 'add' && change.mode !== ADD) return null;
  const { id, surge } = infusion;
  return { id, surge, key: change.key, amount: Number(change.value) || 0 };
}

/**
 * L'effet que le joueur active à la main dans l'action du livre, quand le personnage porte déjà une infusion : le bonus ne
 * compte pas deux fois.
 */
function infusedInstead(effect: EffectDocument): boolean {
  const item = effect.parent;
  if (item?.documentName !== 'Item' || !effect.transfer || effect.disabled) return false;
  const [change, ...others] = changesOf(effect);
  if (!change || others.length || !DEFENSE.test(change.key)) return false;
  const actor = holder(item);
  return [...(actor?.effects ?? [])].some(
    (each) =>
      !!bonusOf(each) &&
      (each.origin === item.uuid || !!each.origin?.startsWith(`${item.uuid}.Item.`)),
  );
}

/** Une défense ne profite que d'une infusion par surge (issue #95) : la plus forte. */
function weaker(effect: EffectDocument): boolean {
  if (effect.parent?.documentName !== 'Actor') return false;
  const own = bonusOf(effect);
  return (
    !!own &&
    outdone(
      own,
      [...effect.parent.effects].flatMap((each) => bonusOf(each) ?? []),
    )
  );
}

export function suspendDuplicates(): void {
  const { prototype } = config().ActiveEffect.documentClass;
  let owner: object | null = prototype;
  while (owner && !Object.hasOwn(owner, 'isSuppressed')) owner = Object.getPrototypeOf(owner);
  const inherited = owner && Object.getOwnPropertyDescriptor(owner, 'isSuppressed')?.get;
  Object.defineProperty(prototype, 'isSuppressed', {
    configurable: true,
    get(this: EffectDocument): boolean {
      if (inherited?.call(this)) return true;
      try {
        return replaced(this) || infusedInstead(this) || weaker(this);
      } catch (error) {
        logError(`effect ${this.uuid}`, error);
        return false;
      }
    },
  });

  // La macro du livre continue de l'activer et de le couper : sans texte flottant, puisque le bonus ne change pas.
  hooks().on(
    'preUpdateActiveEffect',
    (effect: EffectDocument, changed: object, options: { animate?: boolean }) => {
      if ('disabled' in changed && replaced(effect)) options.animate = false;
    },
  );
  hooks().on(
    'updateActiveEffect',
    (effect: EffectDocument, changed: { disabled?: boolean }, _options: object, user: string) => {
      const item = effect.parent;
      if (!isAuthor(user) || changed.disabled !== true || item?.documentName !== 'Item') return;
      const actor = holder(item);
      if (!actor || !marksOf(actor)[keyOf(item, effect)]) return;
      actor
        .update({ flags: { [MODULE_ID]: { [FLAG]: { [keyOf(item, effect)]: false } } } })
        .catch((error: unknown) => logError('replaced effect', error));
    },
  );
}
