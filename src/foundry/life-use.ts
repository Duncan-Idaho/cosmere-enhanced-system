// Les règles qu'une action propose à son usage (`offers`, docs/api.md, § 7) : `life.return`, pour chaque cible morte. Le
// test de l'action n'est pas jugé ici : la règle est seulement proposée, même en auto.
import type { ActionRule, RuleOffer } from '../api/types';
import { catalogApi } from './catalog';
import { actorOf, hooks, translate } from './environment';
import { summarize } from './read';
import { propose } from './rules';
import { hasTalent } from './talents';
import type { ActorDocument, ItemDocument } from './types';

const stands = ({ talent }: RuleOffer, actor: ActorDocument) =>
  talent === undefined || hasTalent(actor)(talent);

export function registerLifeUse(): void {
  hooks().on('cosmere-rpg.useItem', (item: ItemDocument & { actor?: ActorDocument | null }) => {
    const { actor } = item;
    if (!actor) return;
    const { offers = [] } = (catalogApi.find(item as never) as ActionRule | null) ?? {};
    if (!offers.some((offer) => stands(offer, actor))) return;
    for (const token of game.user!.targets) {
      const target = token.actor as unknown as ActorDocument | null;
      if (!target || !summarize(target, 'dead').active) continue;
      const { name } = actorOf(target.uuid);
      void propose(
        { rule: 'life.return', actor: target.uuid, data: { item: item.uuid } },
        translate('CES.Events.ReviveDue', { name }),
      );
    }
  });
}
