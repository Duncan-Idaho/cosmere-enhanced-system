// Une action d'un livre qui infuse sans demander d'investiture (*Hardened Defense*, issue #95) : son usage est refait au nom
// d'une copie en mémoire, qui a la dépense et le coût. Le système ouvre alors sa propre fenêtre de dépense. Rien n'est écrit
// sur l'objet. Ce que l'auteur a écrit sur le sien est gardé tel quel.
import type { ActionRule } from '../../api/types';
import { MODULE_ID } from '../../constants';
import type { RuleSource } from '../../rules/action-use';
import { catalogApi } from '../catalog';
import { hooks, logError } from '../environment';
import type { ActorDocument, ItemDocument } from '../types';

interface UseOptions extends Record<string, unknown> {
  actor?: ActorDocument | null;
  shouldConsume?: boolean;
}
type Usable = ItemDocument & {
  actor?: ActorDocument | null;
  system: { activation?: { consumption?: { resource?: string }[] } };
  clone(changes: object, context: object): ItemDocument;
};
type User = ActorDocument & { useItem(item: ItemDocument, options: object): Promise<unknown> };

/** De 1 point à autant que l'on veut, pris à qui utilise l'action. */
const INVESTITURE = {
  type: 'resource',
  resource: 'inv',
  value: { min: 1, max: -1, actual: 1 },
  matchDocument: {
    steps: [
      {
        target: 'ancestor',
        documentType: 'Actor',
        matchBy: 'document-type',
        reference: null,
        matchMode: 'first',
      },
    ],
  },
};

export function registerInfusionPoints(): void {
  hooks().on('cosmere-rpg.preUseItem', ((item: Usable, options: UseOptions = {}) => {
    const actor = options.actor ?? item.actor;
    if (!actor || options.shouldConsume === false || options[MODULE_ID]) return true;
    const rule = catalogApi.find(item as never) as (ActionRule & { from: RuleSource }) | null;
    if (!rule?.infuses || rule.from === 'item' || rule.infuses.upkeep?.free === 'always') {
      return true;
    }
    const consumption = item.system.activation?.consumption ?? [];
    if (consumption.some(({ resource }) => resource === 'inv')) return true;
    const activation = {
      ...(item.system.activation?.type === 'none' ? { type: 'utility' } : {}),
      ...(rule.cost ? { cost: rule.cost } : {}),
      consumption: [...consumption, INVESTITURE],
    };
    const paying = item.clone({ system: { activation } }, { keepId: true });
    (actor as User)
      .useItem(paying, { ...options, [MODULE_ID]: { paying: true } })
      .catch((error: unknown) => logError('infusion', error));
    return false;
  }) as (...args: never[]) => void);
}
