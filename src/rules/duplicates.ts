// Un effet rangé dans une action d'un livre peut donner déjà le bonus des états que le catalogue pose à son usage : les
// deux ne doivent pas s'additionner. Fonction pure.
import type { EffectTemplate, StateValues } from '../api/types';
import type { EffectChange } from '../states/contributions';

const BONUS = /^system\.attributes\.[^.]+\.bonus$/;
/** `CONST.ACTIVE_EFFECT_MODES.ADD`. */
const ADD = 2;

const adds = ({ key, mode, type }: EffectChange) =>
  BONUS.test(key ?? '') && (type === 'add' || mode === ADD);

/** Tous les changements ajoutent à un attribut : le tri rapide, avant de chercher ce que fait l'action. */
export const onlyBonuses = (changes: readonly EffectChange[]): boolean =>
  changes.length > 0 && changes.every(adds);

function gives({ status, value, target, on }: EffectTemplate, change: EffectChange): boolean {
  if (target !== 'self' || on !== 'use' || !value) return false;
  if (status !== 'enhanced' && status !== 'diminished') return false;
  const { attribute, amount } = value as StateValues['enhanced'];
  return (
    change.key === `system.attributes.${attribute}.bonus` &&
    Number(change.value) === (status === 'enhanced' ? amount : -amount)
  );
}

/** Les rangs des états qui donnent la même chose que cet effet ; `null` s'il donne autre chose, ou plus. */
export function duplicated(
  changes: readonly EffectChange[],
  applies: readonly EffectTemplate[] = [],
): number[] | null {
  if (!onlyBonuses(changes)) return null;
  const found: number[] = [];
  for (const change of changes) {
    const index = applies.findIndex((state, at) => !found.includes(at) && gives(state, change));
    if (index < 0) return null;
    found.push(index);
  }
  return found;
}
