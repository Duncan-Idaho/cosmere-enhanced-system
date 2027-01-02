// Les infusions d'un personnage, dans l'onglet des effets de sa fiche : où elles vivent, leurs points, et de quoi en
// reprendre ou en remettre. Rien ne s'affiche tant qu'il n'a rien infusé.
import type { Infusion, InfusionChange } from '../api/types';
import { translate } from '../foundry/environment';
import { infusionsApi } from '../foundry/infusions/api';
import { actorAt, effectOf, infusionsBy, pointsOf, readInfusion } from '../foundry/infusions/read';
import { hasZones } from '../foundry/infusions/region';
import { showsAsTile } from '../foundry/infusions/tiles';
import { placeMark } from '../foundry/infusions/zones';
import { placedName, reinfuseBy } from '../foundry/infusions/reinfuse';
import { report } from '../foundry/infusions/report';
import type { ActorDocument, EffectDocument } from '../foundry/types';
import { button, element, section } from './dom';
import type { Application } from './index';
import { openButton } from './infusion-tab';
import { recoverWindow } from './recover';
import { readable } from './secrets';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

function row(infusion: Infusion, author: ActorDocument): HTMLElement {
  const line = actions(infusion, author);
  const effect = effectOf(infusion);
  if (effect && readable(effect)) line.append(openButton(effect));
  return line;
}

function actions(infusion: Infusion, author: ActorDocument): HTMLElement {
  const { id, parent } = infusion;
  // D'une cible en plus, ceux de l'infusion d'origine.
  const points = pointsOf(infusion);
  const line = element('li', 'ces-line ces-infusion');
  line.dataset.infusion = id;
  const state = points === null ? text('Own') : text('Points', { points: String(points) });
  const parts = [placedName(infusion), ...(parent ? [text('Linked')] : []), state];
  line.append(element('span', '', parts.join(' · ')));
  if (!author.isOwner) return line;
  const fail = () => report({ ok: false, refused: 'invalid' });
  if (points === null) {
    // Sur soi, ou liée à celle-ci : rien à reprendre, mais l'arrêter est toujours possible.
    const end = async () => report(await infusionsApi.end(id));
    line.append(button(text('End'), 'xmark', end, fail));
    return line;
  }
  const placed = infusion.target !== 'location' || infusion.zone || infusion.tile;
  if (!placed && (hasZones() || showsAsTile(infusion))) {
    const mark = async () => {
      const result = await placeMark(author, infusion);
      if (result) report(result);
    };
    line.append(button(text('Zone.Mark'), 'location-dot', mark, fail));
  }
  line.append(
    button(text('Reinfuse'), 'plus', () => reinfuseBy(author, infusion), fail),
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

/** Une cible en plus change de nom avec les points de l'origine, sans annonce d'infusion. */
export function refreshAuthorOf(effect: EffectDocument, changed: object): void {
  if (!('name' in changed)) return;
  const infusion = readInfusion(effect);
  if (infusion?.parent) redrawAuthor(infusion.author);
}

/** Les points vivent ailleurs que sur l'auteur : sa fiche ouverte ne se redessinerait pas seule. */
export function refreshAuthors({ before, after }: InfusionChange): void {
  const uuid = (after ?? before)?.author;
  if (uuid) redrawAuthor(uuid);
}

function redrawAuthor(uuid: string): void {
  const author = actorAt(uuid);
  if (author?.sheet?.rendered) author.render(false);
}
