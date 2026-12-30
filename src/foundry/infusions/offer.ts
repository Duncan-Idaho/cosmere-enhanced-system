// La fenêtre du début du tour, avant la dépense (décisions de l'humain, issue #89) : poursuivre ses infusions sur soi,
// réinfuser les autres. Le MJ actif l'ouvre chez le joueur de l'auteur, à défaut chez lui, et attend son retour. Fermée
// sans rien saisir, elle poursuit tout et ne réinfuse rien.
import type { Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { config, logError, translate } from '../environment';
import type { ActorDocument } from '../types';
import { actorAt, findInfusion } from './read';
import { closest } from './range';
import { reinfuseWindow } from './reinfuse';

const QUERY = `${MODULE_ID}.reinfuse`;

interface Opened {
  type: 'open';
  key: string;
  /** L'UUID de l'auteur. */
  author: string;
  /** Les identifiants des infusions sur soi à payer, et des autres. */
  own: string[];
  external: string[];
}
type Message = Opened | { type: 'close' | 'answer'; key: string };

interface UserDocument {
  active: boolean;
  isSelf: boolean;
  isGM: boolean;
  character: { uuid: string } | null;
  query(name: string, data: Message, options: object): Promise<unknown>;
}

const dialogs = new Map<string, { close(): Promise<unknown> }>();

const fail = (error: unknown) => logError('reinfuse window', error);
const reason = (label: string): Reason => ({
  rule: 'infusion.upkeep',
  label: translate(`CES.Infusions.${label}`),
});

/** Chez le MJ actif : qui attend le retour d'une fenêtre. */
const waiting = new Map<string, () => void>();

/** Deux messages courts plutôt qu'une requête ouverte aussi longtemps que la fenêtre : l'un l'ouvre, l'autre dit la fin. */
function receive(message: Message): void {
  const { key } = message;
  if (message.type === 'answer') waiting.get(key)?.();
  else if (message.type === 'close') void dialogs.get(key)?.close();
  else void open(message as Opened).catch(fail);
}

async function open({ key, author: uuid, own, external }: Opened): Promise<void> {
  const author = actorAt(uuid);
  const found = (ids: string[]) => ids.flatMap((id) => findInfusion(id) ?? []);
  try {
    if (author) {
      await reinfuseWindow(
        author,
        {
          own: found(own),
          external: found(external).map((each) => closest(author, each, 'reinfuse')),
          hint: translate('CES.Infusions.Offer.TurnHint'),
          origin: { from: 'turn' },
          opened: (dialog) => void dialogs.set(key, dialog),
        },
        { ended: reason('Stopped'), added: reason('Reinfused') },
      );
    }
  } catch (error) {
    // Une fenêtre impossible à ouvrir n'arrête pas la dépense.
    fail(error);
  } finally {
    dialogs.delete(key);
  }
  await send(game.users!.activeGM as unknown as UserDocument | null, { type: 'answer', key });
}

/** Chez cet utilisateur, ou ici. */
async function send(user: UserDocument | null, message: Message): Promise<void> {
  if (!user || user.isSelf) receive(message);
  else await user.query(QUERY, message, { timeout: 30_000 });
}

export function registerOfferQuery(): void {
  config().queries[QUERY] = (message: Message) => {
    receive(message);
    return true;
  };
}

/** Le joueur dont c'est le personnage, sinon un joueur qui le possède ; `null` : le MJ actif, ici. */
function playerOf(author: ActorDocument): UserDocument | null {
  const players = [...(game.users as unknown as Iterable<UserDocument>)].filter(
    (user) =>
      user.active &&
      !user.isGM &&
      (
        author as unknown as { testUserPermission(user: UserDocument, level: string): boolean }
      ).testUserPermission(user, 'OWNER'),
  );
  return players.find(({ character }) => character?.uuid === author.uuid) ?? players[0] ?? null;
}

export interface Offer {
  /** Résolue quand la fenêtre est refermée, d'elle-même ou par `close`, et ses gestes faits. */
  done: Promise<void>;
  /** Ne plus attendre. */
  close(): void;
}

export function offer(author: ActorDocument, own: string[], external: string[]): Offer {
  const key = foundry.utils.randomID();
  const player = playerOf(author);
  const done = new Promise<void>((resolve) => waiting.set(key, resolve)).finally(() =>
    waiting.delete(key),
  );
  send(player, { type: 'open', key, author: author.uuid, own, external }).catch(
    (error: unknown) => {
      fail(error);
      // Joueur parti : la dépense n'attend personne.
      waiting.get(key)?.();
    },
  );
  return {
    done,
    close() {
      waiting.get(key)?.();
      send(player, { type: 'close', key }).catch(fail);
    },
  };
}
