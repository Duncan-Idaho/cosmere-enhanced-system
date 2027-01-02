// L'onglet des effets de la fiche du système n'a pas de quoi en créer un : le MJ a ici un bouton, au-dessus des listes,
// qui pose un effet ordinaire sur le personnage et ouvre sa fenêtre.
import { logError, translate } from '../foundry/environment';
import type { ActorDocument } from '../foundry/types';
import { button, element } from './dom';
import type { Application } from './index';

type EffectClass = { defaultName(context: { parent: ActorDocument }): string };
type Created = { sheet: { render(options: { force: boolean }): unknown } };

async function create(actor: ActorDocument): Promise<void> {
  const effects = CONFIG.ActiveEffect.documentClass as unknown as EffectClass;
  const [effect] = (await actor.createEmbeddedDocuments('ActiveEffect', [
    { name: effects.defaultName({ parent: actor }), img: 'icons/svg/aura.svg' },
  ])) as unknown as Created[];
  effect?.sheet.render({ force: true });
}

/** `enabled` coupé, le bouton d'avant s'en va : un redessin partiel garde l'onglet. */
export function addNewEffectButton(
  { actor, element: sheet, isEditable }: Application,
  enabled: boolean,
): void {
  const tab = sheet.querySelector<HTMLElement>('.tab[data-tab="effects"]');
  if (!actor || !tab) return;
  tab.querySelector('.ces-new-effect')?.remove();
  if (!enabled || !game.user!.isGM || !isEditable) return;
  const label = translate('CES.Sheet.NewEffect');
  const node = button(
    label,
    'plus',
    () => create(actor),
    (error) => logError('sheet, new effect', error),
  );
  node.classList.add('ces-new-effect');
  delete node.dataset.tooltip;
  node.append(element('span', '', label));
  const first = tab.querySelector('app-actor-effects-list');
  if (first) first.before(node);
  else tab.append(node);
}
