// Ce que la section de la fiche d'objet écrit : le drapeau `action`, le drapeau `apply` des effets rangés dans l'objet, et
// la copie de la règle héritée sur l'objet, pour la remplacer. Les données sont celles de docs/api.md, § 7.
import type { ActionRule, EffectApplication, EffectTemplate, StateDuration } from '../api/types';
import { checkRule } from '../catalog/validate';
import { MODULE_ID } from '../constants';
import { inheritedRule } from '../foundry/catalog';
import { generation } from '../foundry/environment';
import type { EffectDocument, ItemDocument } from '../foundry/types';
import { itemStateEffect } from '../foundry/write';
import { contributionChanges } from '../states/contributions';
import { wholeDuration } from '../states/expiry';
import { type ActionFlag, flagOf } from './rule-edit';

export type WritableItem = ItemDocument & {
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  unsetFlag(scope: string, key: string): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
};

/** Drapeau interne : un effet que « remplacer » a recopié, et que « revenir » retire. */
const COPIED = 'copied';

/** Le drapeau écrit ; illisible, il est à refaire : la section repart de rien. */
export function actionFlag(item: ItemDocument): ActionFlag {
  const flag = item.flags?.[MODULE_ID]?.action;
  if (!flag) return {};
  try {
    checkRule(flag, item.uuid);
  } catch {
    return {};
  }
  return flag as ActionFlag;
}

/** Le drapeau remplacé d'un bloc : `setFlag` fusionnerait, et garderait ce qu'on retire. */
export async function writeFlag(item: WritableItem, flag: ActionFlag): Promise<void> {
  await item.unsetFlag(MODULE_ID, 'action');
  // Vide, sans rien d'hérité à couper : autant ne rien écrire.
  if (Object.keys(flag).length || inheritedRule(item)) {
    await item.setFlag(MODULE_ID, 'action', flag);
  }
}

export async function setApply(
  effect: EffectDocument,
  apply: Pick<EffectApplication, 'target' | 'on'> | null,
): Promise<void> {
  if (!apply) {
    await (effect as unknown as WritableItem).unsetFlag(MODULE_ID, 'apply');
    return;
  }
  // Non transféré : posé à l'usage, il n'agit pas sur qui porte l'objet.
  await effect.update({ transfer: false, [`flags.${MODULE_ID}.apply`]: apply });
}

async function effectOf(
  item: ItemDocument,
  template: EffectTemplate,
  levels: number,
): Promise<Record<string, unknown>> {
  const { status, name, value, duration, changes = {}, target, on, turnOf } = template;
  // Le champ de Foundry n'accepte pas de rangs : ils vont dans le drapeau.
  const ranked = typeof duration?.value === 'object' && duration.value !== null;
  const whole = duration && !ranked ? wholeDuration(duration as Partial<StateDuration>) : null;
  const added = contributionChanges(changes, generation());
  let data: Record<string, unknown>;
  if (status) {
    data = await itemStateEffect(status, { value: value ?? undefined, levels }, whole);
  } else {
    data = { name: name ?? item.name, img: item.img ?? 'icons/svg/aura.svg' };
    if (whole && generation() >= 14) data.duration = whole;
    else if (whole) data.flags = { [MODULE_ID]: { duration: whole } };
  }
  if (added.length) {
    const holder = (generation() >= 14 ? (data.system ??= {}) : data) as { changes?: object[] };
    holder.changes = [...(holder.changes ?? []), ...added];
  }
  const flags = (data.flags ?? {}) as Record<string, Record<string, unknown>>;
  const apply = { target, on, ...(turnOf ? { turnOf } : {}), ...(ranked ? { duration } : {}) };
  return {
    ...data,
    _id: foundry.utils.randomID(),
    transfer: false,
    flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], apply, [COPIED]: true } },
  };
}

/** Recopie sur l'objet ce qu'on lui connaît : ce qui est écrit l'emporte ensuite, et se modifie. */
export async function copyRule(item: WritableItem, rule: ActionRule): Promise<void> {
  // La même entrée répétée : autant de niveaux (Exhausted).
  const entries = new Map<string, { template: EffectTemplate; levels: number }>();
  for (const template of rule.applies ?? []) {
    const key = JSON.stringify(template);
    const found = entries.get(key);
    if (found) found.levels += 1;
    else entries.set(key, { template, levels: 1 });
  }
  const effects = [];
  for (const { template, levels } of entries.values()) {
    effects.push(await effectOf(item, template, levels));
  }
  if (effects.length) {
    await item.createEmbeddedDocuments('ActiveEffect', effects, { keepId: true });
  }
  // Écrit même vide : la règle est désormais celle de l'objet.
  await item.setFlag(MODULE_ID, 'action', flagOf(rule));
}

/** Rend l'objet à ce qu'on lui connaît : les effets recopiés sont retirés, les autres ne sont plus posés. */
export async function removeWritten(item: WritableItem): Promise<void> {
  const effects = [...(item.effects ?? [])];
  const copied = effects.filter((effect) => effect.flags[MODULE_ID]?.[COPIED]);
  for (const effect of effects) {
    if (!copied.includes(effect) && effect.flags[MODULE_ID]?.apply) await setApply(effect, null);
  }
  if (copied.length) {
    const ids = copied.map(({ id }) => id);
    await item.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
  await item.unsetFlag(MODULE_ID, 'action');
}
