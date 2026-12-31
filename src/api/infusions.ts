// `ces.infusions` : les gestes du moteur, la portée et les fenêtres (docs/api.md, § 11).
import { infusionsApi } from '../foundry/infusions/api';
import { reachOf } from '../foundry/infusions/range';
import { actorAt, findInfusion, infusionsBy, pointsOf } from '../foundry/infusions/read';
import { reinfuseBy } from '../foundry/infusions/reinfuse';
import { report } from '../foundry/infusions/report';
import { recoverWindow } from '../sheet/recover';
import type { InfusionsApi } from './types';

/** L'infusion à points de cet identifiant, avec son auteur, qui la tient dans sa liste. */
function known(id: string) {
  const infusion = findInfusion(id);
  const author = infusion && actorAt(infusion.author);
  if (!infusion || !author || pointsOf(infusion) === null) return null;
  const root = infusion.parent ?? id;
  return infusionsBy(author).some((each) => each.id === root) ? { infusion, author } : null;
}

/** La même, pour ouvrir une fenêtre : sinon, l'appelant en est averti. */
function openable(id: string) {
  const found = known(id);
  if (found?.author.isOwner) return found;
  report({ ok: false, refused: found ? 'noRight' : 'invalid' });
  return null;
}

export const infusions: InfusionsApi = Object.freeze({
  ...infusionsApi,
  range: (id, gesture) => {
    const found = known(id);
    return found && reachOf(found.author, found.infusion, gesture);
  },
  openReinfuse: async (id) => {
    const found = openable(id);
    if (found) await reinfuseBy(found.author, found.infusion);
  },
  openRecover: async (id) => {
    const found = openable(id);
    if (found) await recoverWindow(found.author, [found.infusion]);
  },
} satisfies InfusionsApi);
