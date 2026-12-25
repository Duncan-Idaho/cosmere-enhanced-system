// Les conditions du système, complétées par ce que chacune fait, et Braced ajouté à la palette du jeton : un état posé
// par la fiche, la palette, une macro ou l'API porte les mêmes changements.
import type { ExpiryEvent } from '../api/types';
import { MODULE_ID } from '../constants';
import { contributionChanges, contributionName, type EffectChange } from '../states/contributions';
import { DEFINITIONS, isStatusId } from '../states/definitions';
import { config, generation } from './environment';
import type { StatusEffect } from './types';

const BRACED: StatusEffect = {
  id: 'braced',
  name: 'CES.Status.Braced',
  img: `modules/${MODULE_ID}/assets/braced.svg`,
  _id: 'condbraced000000',
};

/** Un changement déjà là, écrit par un autre module à la forme de la V13 : les deux formes ne se mélangent pas. */
const TYPES = ['custom', 'multiply', 'add', 'downgrade', 'upgrade', 'override'];
const native = ({ mode, ...change }: EffectChange): EffectChange =>
  mode === undefined ? change : { ...change, type: TYPES[mode] ?? 'custom' };

export function completeStatus(status: StatusEffect, generation: number): void {
  if (!isStatusId(status.id)) return;
  const { changes, version } = DEFINITIONS[status.id];
  const added = contributionChanges(changes, generation);
  if (generation < 14) status.changes = [...(status.changes ?? []), ...added];
  else {
    const present = [...(status.changes ?? []).map(native), ...(status.system?.changes ?? [])];
    delete status.changes;
    status.system = { ...status.system, changes: [...present, ...added] };
  }
  status.flags = {
    ...status.flags,
    [MODULE_ID]: { ...status.flags?.[MODULE_ID], definition: version },
  };
}

export function registerConditions(): void {
  const { statusEffects } = config();
  if (![...statusEffects].some(({ id }) => id === BRACED.id)) statusEffects.push({ ...BRACED });
  for (const status of statusEffects) completeStatus(status, generation());
}

/** V14 : les événements du socle, pour que la fin d'un état puisse les nommer dans le champ natif `duration`. */
export function registerExpiryEvents(): void {
  const events = config().ActiveEffect.expiryEvents;
  if (!events) return;
  const add = (event: ExpiryEvent, label: string) => (events[event] = `CES.Expiry.${label}`);
  add('cosmere-enhanced-system.rest', 'Rest');
  add('cosmere-enhanced-system.longRest', 'LongRest');
  add('cosmere-enhanced-system.moveOrAttack', 'MoveOrAttack');
  add('cosmere-enhanced-system.sceneEnd', 'SceneEnd');
}

/**
 * Foundry n'applique pas les changements du socle : il ne saurait pas les additionner (le système multiplie ceux d'un
 * effet à niveaux comme une formule). Le socle les lit sur les effets et publie la donnée lui-même (`prepare.ts`).
 */
export function skipContributions(): void {
  const prototype = config().ActiveEffect.documentClass.prototype as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const ours = (change: unknown) => contributionName((change as EffectChange).key ?? '') !== null;
  if (generation() < 14) {
    const apply = prototype.apply!;
    prototype.apply = function (this: unknown, actor, change, ...rest) {
      return ours(change) ? {} : apply.call(this, actor, change, ...rest);
    };
  } else {
    const shouldApply = prototype.shouldApplyChange!;
    prototype.shouldApplyChange = function (this: unknown, change, ...rest) {
      return !ours(change) && shouldApply.call(this, change, ...rest);
    };
  }
}
