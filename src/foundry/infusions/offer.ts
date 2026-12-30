// La fenêtre qui propose de réinfuser au début du tour, avant la dépense (décision de l'humain, issue #89). Le MJ actif
// l'ouvre chez le joueur de l'auteur, à défaut chez lui, et attend son retour. Fermée sans rien saisir, elle ne réinfuse rien.
import { MODULE_ID } from '../../constants';
import { config, logError, translate } from '../environment';
import type { ActorDocument } from '../types';
import { investitureOf } from './read';

const QUERY = `${MODULE_ID}.reinfuse`;

/** Les points remis, par infusion. */
export type Added = Record<string, number>;

interface Opened {
  type: 'open';
  key: string;
  author: string;
  investiture: number;
  /** Ce que ses infusions sur soi vont lui prendre. */
  own: number;
  infusions: { id: string; name: string }[];
}
type Message =
  Opened | { type: 'close'; key: string } | { type: 'answer'; key: string; added: Added };

interface UserDocument {
  active: boolean;
  isSelf: boolean;
  isGM: boolean;
  character: { uuid: string } | null;
  query(name: string, data: Message, options: object): Promise<unknown>;
}

interface Dialog {
  close(): Promise<unknown>;
  element: HTMLElement;
}
const dialogs = new Map<string, Dialog>();

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Offer.${key}`, data);

const fields = (form: HTMLElement) => [
  ...form.querySelectorAll<HTMLInputElement>('input[data-infusion]'),
];

/** Jamais plus que l'investiture, toutes infusions réunies. */
function readAdded(form: HTMLElement, investiture: number): Added {
  let left = investiture;
  const added: Added = {};
  for (const input of fields(form)) {
    const points = Math.min(Math.max(0, Math.trunc(input.valueAsNumber || 0)), left);
    left -= points;
    if (points) added[input.dataset.infusion!] = points;
  }
  return added;
}

function contentOf({ investiture, own, infusions }: Opened): string {
  const content = document.createElement('div');
  const line = (value: string) => {
    const node = document.createElement('p');
    node.textContent = value;
    content.append(node);
  };
  line(text('Hint', { investiture: String(investiture) }));
  if (own) line(text('Own', { points: String(own) }));
  for (const { id, name } of infusions) {
    const group = document.createElement('div');
    group.className = 'form-group';
    const label = document.createElement('label');
    label.textContent = name;
    const input = document.createElement('input');
    input.type = 'number';
    input.name = `reinfuse.${id}`;
    input.dataset.infusion = id;
    input.min = '0';
    input.max = String(investiture);
    input.step = '1';
    input.setAttribute('value', '0');
    input.setAttribute('aria-label', name);
    group.append(label, input);
    content.append(group);
  }
  return content.innerHTML;
}

async function ask(opened: Opened): Promise<Added | null> {
  const { key, author, investiture } = opened;
  const { DialogV2 } = foundry.applications.api as unknown as {
    DialogV2: { wait(config: object): Promise<Added | string | null | undefined> };
  };
  try {
    const answer = await DialogV2.wait({
      window: { title: text('Title', { name: author }) },
      classes: ['ces-reinfuse'],
      position: { width: 360 },
      content: contentOf(opened),
      buttons: [
        {
          action: 'ok',
          label: text('Continue'),
          default: true,
          callback: (_: Event, { form }: { form: HTMLFormElement }) => readAdded(form, investiture),
        },
      ],
      render: (_: Event, dialog: Dialog) => void dialogs.set(key, dialog),
      rejectClose: false,
    });
    return answer && typeof answer === 'object' ? answer : null;
  } finally {
    dialogs.delete(key);
  }
}

/** Chez le MJ actif : qui attend le retour d'une fenêtre. */
const waiting = new Map<string, (added: Added) => void>();

/**
 * Deux messages courts plutôt qu'une requête ouverte aussi longtemps que la fenêtre : l'un l'ouvre, l'autre rapporte les
 * points.
 */
function receive(message: Message): void {
  const { key } = message;
  if (message.type === 'answer') waiting.get(key)?.(message.added);
  else if (message.type === 'close') void dialogs.get(key)?.close();
  else void answer(message).catch((error: unknown) => logError('reinfuse window', error));
}

async function answer(opened: Opened): Promise<void> {
  const added = await ask(opened).catch((error: unknown) => {
    // Une fenêtre impossible à ouvrir n'arrête pas la dépense.
    logError('reinfuse window', error);
    return null;
  });
  await send(game.users!.activeGM as unknown as UserDocument | null, {
    type: 'answer',
    key: opened.key,
    added: added ?? {},
  });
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
  /** Résolue quand la fenêtre est refermée, d'elle-même ou par `close`. */
  added: Promise<Added>;
  /** Ne plus attendre : rien n'est réinfusé. */
  close(): void;
}

export function offer(author: ActorDocument, infusions: Opened['infusions'], own: number): Offer {
  const key = foundry.utils.randomID();
  const player = playerOf(author);
  const fail = (error: unknown) => logError('reinfuse window', error);
  const added = new Promise<Added>((resolve) => waiting.set(key, resolve)).finally(() =>
    waiting.delete(key),
  );
  const opened: Opened = {
    type: 'open',
    key,
    author: author.name,
    investiture: investitureOf(author).value,
    own,
    infusions,
  };
  send(player, opened).catch((error: unknown) => {
    fail(error);
    // Joueur parti : la dépense n'attend personne.
    waiting.get(key)?.({});
  });
  return {
    added,
    close() {
      waiting.get(key)?.({});
      send(player, { type: 'close', key }).catch(fail);
    },
  };
}
