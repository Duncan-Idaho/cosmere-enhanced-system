// Le retour à la vie tenté par *Resuscitation* : à l'usage de son action, ou de *Field Medicine* par qui a le talent,
// sur une cible morte. Le test n'est pas jugé ici : la règle `life.return` est seulement proposée, même en auto.
import { fingerprint } from '../catalog/fingerprint';
import { actorOf, hooks, translate } from './environment';
import { summarize } from './read';
import { propose } from './rules';
import type { ActorDocument, ItemDocument } from './types';

const RESUSCITATION = '4868e5cf2a086e1c197ce0bbc29720db9e95527e1a64341c6a346ace2eaae8d2';
const FIELD_MEDICINE = 'cdfec826b5a985ca1b1d20126697575fa073fab3d13452bf0017e82ec570c528';

const is = (item: ItemDocument, print: string) =>
  !!item.system.id && fingerprint(item.system.id) === print;

const attempts = (item: ItemDocument, actor: ActorDocument) =>
  is(item, RESUSCITATION) ||
  (is(item, FIELD_MEDICINE) &&
    [...actor.items].some((other) => other.type === 'talent' && is(other, RESUSCITATION)));

export function registerLifeUse(): void {
  hooks().on('cosmere-rpg.useItem', (item: ItemDocument & { actor?: ActorDocument | null }) => {
    const { actor } = item;
    if (!actor || !attempts(item, actor)) return;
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
