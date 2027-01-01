// La fenêtre du début du tour, avant la dépense (décisions de l'humain, issue #89) : poursuivre ses infusions sur soi,
// réinfuser les autres. Le MJ actif l'ouvre chez le joueur de l'auteur, à défaut chez lui, et attend son retour. Fermée
// sans valider, elle ne décide rien : la dépense attend (later.ts).
import type { Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { config, logError, resolve, translate } from '../environment';
import { maintainedBy } from '../maintained';
import type { ActorDocument, ItemDocument } from '../types';
import { alertLater } from './later';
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
  /** Les UUID des actions à maintenir. */
  maintained?: string[];
}
/** Ce qui se décide dans la fenêtre. */
type Decisions = Pick<Opened, 'own' | 'external' | 'maintained'>;
type Message =
  | Opened
  | { type: 'close'; key: string }
  /** `decided` : validée, et ses gestes faits. */
  | { type: 'answer'; key: string; decided: boolean };

export interface UserDocument {
  id: string;
  name: string;
  active: boolean;
  isSelf: boolean;
  isGM: boolean;
  character: { uuid: string } | null;
  query(name: string, data: object, options: object): Promise<unknown>;
}

interface Dialog {
  close(): Promise<unknown>;
  bringToFront(): void;
  element: HTMLElement | null;
}

/** Les fenêtres de ce client ; `null` : pas encore affichée. */
const dialogs = new Map<string, Dialog | null>();

const fail = (error: unknown) => logError('reinfuse window', error);
const reason = (label: string): Reason => ({
  rule: 'infusion.upkeep',
  label: translate(`CES.Infusions.${label}`),
});

/** Chez le MJ actif : qui attend le retour d'une fenêtre. */
const waiting = new Map<string, (decided: boolean) => void>();

/** Deux messages courts plutôt qu'une requête ouverte aussi longtemps que la fenêtre : l'un l'ouvre, l'autre dit la fin. */
function receive(message: Message): void {
  const { key } = message;
  if (message.type === 'answer') waiting.get(key)?.(message.decided);
  else if (message.type === 'close') void dialogs.get(key)?.close();
  else void open(message).catch(fail);
}

async function open({ key, author: uuid, own, external, maintained = [] }: Opened): Promise<void> {
  if (dialogs.has(key)) {
    const shown = dialogs.get(key);
    // Validée, elle est déjà fermée : ses gestes finissent.
    if (shown?.element?.isConnected) shown.bringToFront();
    return;
  }
  dialogs.set(key, null);
  const author = actorAt(uuid);
  let decided = false;
  const found = (ids: string[]) => ids.flatMap((id) => findInfusion(id) ?? []);
  try {
    if (author) {
      decided = await reinfuseWindow(
        author,
        {
          own: found(own),
          external: found(external).map((each) => closest(author, each, 'reinfuse')),
          maintained: maintained.flatMap((item) => {
            const found = resolve(item) as unknown as ItemDocument | null;
            return found && maintainedBy(author, item).length ? [found] : [];
          }),
          hint: translate('CES.Infusions.Offer.TurnHint'),
          origin: { from: 'turn' },
          opened: (dialog) => void dialogs.set(key, dialog as Dialog),
        },
        { ended: reason('Stopped'), added: reason('Reinfused') },
      );
    }
  } catch (error) {
    // Une fenêtre impossible à ouvrir laisse la dépense en attente, jusqu'à la fin du tour.
    fail(error);
  } finally {
    dialogs.delete(key);
  }
  const gm = game.users!.activeGM as unknown as UserDocument | null;
  if (gm) await send(gm, { type: 'answer', key, decided });
  else await alertLater(author, key);
}

/** Chez cet utilisateur ; directement si c'est ici. */
async function send(user: UserDocument, message: Message): Promise<void> {
  if (user.isSelf) receive(message);
  else await user.query(QUERY, message, { timeout: 30_000 });
}

export function registerOfferQuery(): void {
  config().queries[QUERY] = (message: Message) => {
    receive(message);
    return true;
  };
}

/** Le joueur dont c'est le personnage, sinon un joueur qui le possède ; `null` : aucun, ce sera le MJ actif, ici. */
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
  /** Chez qui elle est ouverte. */
  user: UserDocument;
  /** Résolue quand la fenêtre est refermée ; vrai : validée, et ses gestes faits. */
  done: Promise<boolean>;
  /** La remontre à qui l'a déjà : au premier plan, ou de nouveau après un rechargement. */
  show(): void;
  /** Ne plus attendre. */
  close(): void;
}

export function offer(
  author: ActorDocument,
  decisions: Decisions,
  user: UserDocument = playerOf(author) ?? (game.user as unknown as UserDocument),
): Offer {
  const key = foundry.utils.randomID();
  const done = new Promise<boolean>((resolve) => waiting.set(key, resolve)).finally(() =>
    waiting.delete(key),
  );
  const { own, external, maintained } = decisions;
  const show = () => {
    send(user, { type: 'open', key, author: author.uuid, own, external, maintained }).catch(
      (error: unknown) => {
        fail(error);
        // Joueur parti : rien n'est décidé.
        waiting.get(key)?.(false);
      },
    );
  };
  show();
  return {
    user,
    done,
    show,
    close() {
      waiting.get(key)?.(false);
      send(user, { type: 'close', key }).catch(fail);
    },
  };
}
