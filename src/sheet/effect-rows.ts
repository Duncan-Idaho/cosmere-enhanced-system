// Ce que la liste d'effets de la fiche montre, et sous quel titre (docs/api.md, § 11). Une règle de la fiche seulement :
// `isTemporary`, que Foundry lit pour l'expiration et les icônes des jetons, ne change pas.
import { MODULE_ID } from '../constants';
import { readInfusion } from '../foundry/infusions/read';
import { readDuration } from '../foundry/read';
import type { EffectDocument } from '../foundry/types';

/** Les trois listes du système. */
export type EffectListType = 'temporary' | 'passive' | 'inactive';

/** Une durée de Foundry 13, écrite dans sa fenêtre. */
const nativeDuration = ({ _source }: EffectDocument): boolean => {
  const { seconds, rounds, turns } = (_source.duration ?? {}) as Record<string, unknown>;
  return !!(seconds || rounds || turns);
};

/** Une durée, ou de l'investiture, qui est une autre forme de compteur (décision de l'humain du 2027-01-02, #139). */
export function lasts(effect: EffectDocument): boolean {
  const { value, expiry } = readDuration(effect);
  return value !== null || expiry !== null || nativeDuration(effect) || !!readInfusion(effect);
}

export const listOf = (effect: EffectDocument): EffectListType =>
  !effect.active ? 'inactive' : lasts(effect) ? 'temporary' : 'passive';

/** Né de la condition du système, et rien d'autre : le panneau des états le montre déjà. */
function isPlainState(effect: EffectDocument): boolean {
  const [status, ...others] = effect.statuses;
  if (!status || others.length || lasts(effect)) return false;
  return effect.id.startsWith(`cond${status}`) || 'definition' in (effect.flags[MODULE_ID] ?? {});
}

/** Rangé dans une action, qui le pose à l'usage : il n'agit pas, et le personnage porte déjà celui qui est posé. */
export const isStored = (effect: EffectDocument): boolean =>
  effect.parent?.documentName === 'Item' && !effect.transfer && !!effect.flags[MODULE_ID]?.apply;

/** Un effet posé sur le personnage a-t-il sa ligne ? L'infusion d'un lieu vit sur l'auteur sans agir sur lui. */
export const hasRow = (effect: EffectDocument): boolean =>
  !isPlainState(effect) && readInfusion(effect)?.target !== 'location';
