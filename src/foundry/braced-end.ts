// Règle `braced.end` : Braced finit au déplacement, à l'attaque et à la fin de la rencontre.
import type { Reason, RuleRequest, StateChange } from '../api/types';
import { actorOf, hooks, translate } from './environment';
import { expire } from './expiry';
import { readDuration } from './read';
import { isAttack } from './rolls';
import { registerRule, trigger } from './rules';
import type { ActorDocument, ItemDocument, TokenDocument } from './types';
import { write } from './write';

const EVENT = 'cosmere-enhanced-system.moveOrAttack';
type End = 'move' | 'attack' | 'combatEnd';

const braced = (actor: ActorDocument) => actor.statuses.has('braced');

/** Un effet qui nomme lui-même « déplacement ou attaque » finit aussi. */
const expiring = (actor: ActorDocument) =>
  [...actor.effects].some((effect) => effect.active && readDuration(effect).expiry === EVENT);

const due = (actor: ActorDocument, end: End) =>
  braced(actor) || (end !== 'combatEnd' && expiring(actor));

function end(actor: ActorDocument | null | undefined, event: End): void {
  if (!actor || !due(actor, event)) return;
  void trigger(
    { rule: 'braced.end', actor: actor.uuid, data: { event } },
    translate('CES.Events.BracedDue', { name: actor.name }),
  );
}

async function play({ actor: uuid, data }: RuleRequest) {
  const actor = actorOf(uuid);
  const reason: Reason = { rule: 'braced.end' };
  const changes: StateChange[] = [];
  if (data.event !== 'combatEnd') changes.push(...(await expire([actor], EVENT, { reason })));
  if (braced(actor)) {
    const removed = await write({
      type: 'remove',
      actor: uuid,
      target: 'braced',
      options: { reason },
    });
    if (removed.ok) changes.push(removed.change);
  }
  return changes.length
    ? { label: translate('CES.Events.BracedDone', { name: actor.name }), changes }
    : null;
}

export function registerBracedEnd(): void {
  registerRule('braced.end', {
    applies: ({ actor, data }) => due(actorOf(actor), data.event as End),
    play,
  });
  const { on } = hooks();
  // Le déplacement d'un jeton est vu par le MJ actif, qui écrit.
  on('updateToken', (token: TokenDocument, changes: Record<string, unknown>) => {
    if (!game.users!.activeGM?.isSelf) return;
    if ('x' in changes || 'y' in changes || 'elevation' in changes) end(token.actor, 'move');
  });
  // L'usage n'est annoncé que chez qui utilise l'action : la demande va au MJ actif.
  on('cosmere-rpg.useItem', (item: ItemDocument & { actor?: ActorDocument | null }) => {
    if (isAttack(item)) end(item.actor, 'attack');
  });
  on('deleteCombat', (combat: { combatants: Iterable<{ actor: ActorDocument | null }> }) => {
    if (!game.users!.activeGM?.isSelf) return;
    const actors = new Set([...combat.combatants].map(({ actor }) => actor));
    for (const actor of actors) end(actor, 'combatEnd');
  });
}
