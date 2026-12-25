// Les actions que le personnage ne peut pas faire, grisées dans l'onglet des actions, avec la raison en infobulle. C'est
// `usable` qui répond ; un clic garde le comportement du système et du socle.
import { resolve } from '../foundry/environment';
import type { ItemDocument } from '../foundry/types';
import { usable } from '../foundry/usable';
import type { Application } from './index';

const ENTRIES = '.tab[data-tab="actions"] .item[data-item-uuid]';

export function markActions({ actor, element }: Application): void {
  if (!actor) return;
  for (const entry of element.querySelectorAll<HTMLElement>(ENTRIES)) {
    const button = entry.querySelector<HTMLElement>('[data-action="use-item"]');
    const item = resolve(entry.dataset.itemUuid!) as unknown as ItemDocument | null;
    // Un trait d'adversaire agit de lui-même : ce n'est pas une action.
    if (!button || !item || item.type === 'trait') continue;
    const { allowed, by } = usable(actor, item);
    // Un redessin partiel garde les autres lignes : la marque se retire aussi.
    if (allowed === !entry.classList.contains('ces-unusable')) continue;
    entry.classList.toggle('ces-unusable', !allowed);
    if (allowed) button.dataset.tooltip = 'COSMERE.Actor.Sheet.Actions.Use';
    else button.dataset.tooltip = foundry.utils.escapeHTML(by!.label);
  }
}
