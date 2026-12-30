// Les infusions d'un personnage, dans l'onglet des effets de sa fiche : où elles vivent, leurs points, et de quoi en
// reprendre ou en remettre. Rien ne s'affiche tant qu'il n'a rien infusé.
import type { Infusion, InfusionChange } from '../api/types';
import { translate } from '../foundry/environment';
import { infusionsApi } from '../foundry/infusions/api';
import { actorAt, infusionsBy } from '../foundry/infusions/read';
import { nameOf, reinfuseBy } from '../foundry/infusions/reinfuse';
import { report } from '../foundry/infusions/report';
import type { ActorDocument } from '../foundry/types';
import { button, element, section } from './dom';
import type { Application } from './index';
import { recoverWindow } from './recover';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

function row(infusion: Infusion, author: ActorDocument): HTMLElement {
  const { id, points, parent, location, carrier } = infusion;
  const line = element('li', 'ces-line ces-infusion');
  line.dataset.infusion = id;
  const state = parent
    ? text('Linked')
    : points === null
      ? text('Own')
      : text('Points', { points: String(points) });
  const where = location ?? carrier.name;
  line.append(element('span', '', [nameOf(infusion), where, state].join(' · ')));
  if (parent || !author.isOwner) return line;
  const fail = () => report({ ok: false, refused: 'invalid' });
  if (points === null) {
    // Sur soi : rien à reprendre, mais l'arrêter est toujours possible.
    const end = async () => report(await infusionsApi.end(id));
    line.append(button(text('End'), 'xmark', end, fail));
    return line;
  }
  line.append(
    button(text('Reinfuse'), 'plus', () => reinfuseBy(author, [infusion]), fail),
    button(text('Recover'), 'rotate-left', () => recoverWindow(author, [infusion]), fail),
  );
  return line;
}

export function addInfusions({ actor, element: sheet }: Application): void {
  const tab = sheet.querySelector<HTMLElement>('.tab[data-tab="effects"]');
  if (!actor || !tab) return;
  // Un redessin partiel garde l'onglet : la section d'avant s'en va.
  tab.querySelector('.ces-infusions')?.remove();
  const infusions = infusionsBy(actor);
  if (!infusions.length) return;
  const part = section('ces-infusions', text('Title'));
  const list = element('ul', 'ces-rule');
  list.append(...infusions.map((infusion) => row(infusion, actor)));
  part.append(list);
  tab.append(part);
}

/** Les points vivent ailleurs que sur l'auteur : sa fiche ouverte ne se redessinerait pas seule. */
export function refreshAuthors({ before, after }: InfusionChange): void {
  const uuid = (after ?? before)?.author;
  const author = uuid ? actorAt(uuid) : null;
  if (author?.sheet?.rendered) author.render(false);
}
