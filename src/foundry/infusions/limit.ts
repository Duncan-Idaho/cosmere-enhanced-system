// En rencontre, une seule réinfusion par tour (issue #105) : le compte est en mémoire, chez chaque client. Qui prend ou rend
// une partie le dit aux autres ; le MJ actif, qui règle les tours, dit quand un nouveau tour commence.
import { MODULE_ID } from '../../constants';
import { createTurnLimit, type Part } from '../../infusions/choice';
import { config, logError } from '../environment';
import type { StepContext } from '../turns';
import type { ActorDocument } from '../types';
import { clockOf } from './clock';

const QUERY = `${MODULE_ID}.reinfuseLimit`;

interface Message {
  type: 'take' | 'release' | 'newTurn';
  combat: string;
  author: string;
  part: Part;
}

const limit = createTurnLimit();

function apply({ type, combat, author, part }: Message): void {
  if (type === 'newTurn') limit.newTurn(combat, author);
  else limit[type](combat, author, part);
}

function share(message: Message): void {
  apply(message);
  const users = game.users as unknown as Iterable<{
    active: boolean;
    isSelf: boolean;
    query(name: string, data: Message, options: object): Promise<unknown>;
  }>;
  for (const user of users) {
    if (!user.active || user.isSelf) continue;
    user
      .query(QUERY, message, { timeout: 30_000 })
      .catch((error: unknown) => logError('reinfuse limit', error));
  }
}

/** La rencontre qui compte les tours de cet auteur ; `null` : hors rencontre, ou sans MJ pour les régler. */
const combatOf = (author: ActorDocument): string | null =>
  (game.users!.activeGM && clockOf(author.uuid, undefined, null)?.id) || null;

export function alreadyReinfused(author: ActorDocument, part: Part): boolean {
  const combat = combatOf(author);
  return !!combat && limit.taken(combat, author.uuid, part);
}

/** Prend la partie du tour, avant le geste ; `null` : déjà prise. La fonction rendue la libère. */
export function takeTurn(author: ActorDocument, part: Part): (() => void) | null {
  const combat = combatOf(author);
  if (!combat) return () => {};
  if (limit.taken(combat, author.uuid, part)) return null;
  const message = { combat, author: author.uuid, part };
  share({ type: 'take', ...message });
  return () => share({ type: 'release', ...message });
}

/** Au début d'un tour, chez le MJ actif : les deux tours d'un boss sont deux tours. */
export async function newReinfuseTurn({ event, actor }: StepContext): Promise<void> {
  if (actor) share({ type: 'newTurn', combat: event.combat, author: actor.uuid, part: 'one' });
}

export function registerReinfuseLimit(): void {
  config().queries[QUERY] = (message: Message) => {
    apply(message);
    return true;
  };
}
