// La dépense qui attend une décision (issue #106) : la fenêtre du début du tour, puis, si l'on décide plus tard, une carte
// qui la rouvre. Tout se règle chez le MJ actif, une fois par attente ; la carte garde de quoi survivre à un rechargement.
// Avec l'alerte sans MJ, ce sont les seules cartes de chat du socle (décisions de l'humain du 2026-12-30).
import type { Infusion } from '../../api/types';
import { MODULE_ID } from '../../constants';
import {
  type CardData,
  closes,
  readCard,
  reported,
  spends,
  type Waiting,
} from '../../infusions/later';
import { config, hooks, logError, resolve, translate } from '../environment';
import { finish } from '../expiry';
import { maintainedName } from '../maintain';
import { canDecide, endingIn } from '../maintained';
import { alertNoGM } from '../no-gm';
import { play } from '../rules';
import { senderOf } from '../sender';
import type { StepContext } from '../turns';
import { readPhase } from '../read';
import type { ActorDocument, EffectDocument, ItemDocument } from '../types';
import { type Offer, offer, type UserDocument } from './offer';
import { actorAt, findInfusion } from './read';
import { nameOf } from './reinfuse';
import { owns } from './write';

const QUERY = `${MODULE_ID}.later`;
const BUTTON = 'ces-later-open';

interface Message {
  id: string;
  author: { isGM: boolean } | null;
  flags: Record<string, Record<string, unknown> | undefined>;
  update(data: object): Promise<unknown>;
}

interface Wait extends Waiting {
  offer?: Offer;
  /** L'identifiant de la carte, une fois écrite. */
  card?: Promise<string | null>;
  settled?: Promise<void>;
}

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Later.${key}`, data);
const fail = (error: unknown) => logError('infusions, later', error);
const messages = () =>
  game.messages as unknown as Iterable<Message> & { get(id: string): Message | undefined };

/** Chez le MJ actif. */
const waits = new Set<Wait>();
const byCard = new Map<string, Wait>();

/** Ce que dit une carte. Un joueur peut écrire n'importe quel drapeau sur ses messages : seule celle d'un MJ compte. */
const cardOf = (message: Message | undefined): CardData | null =>
  message?.author?.isGM ? readCard(message.flags[MODULE_ID]?.later) : null;

/** L'attente d'une carte, reprise après un rechargement ; `null` : réglée, ou pas une carte à nous. */
function waitOf(message: Message | undefined): Wait | null {
  const data = cardOf(message);
  if (!message || !data || data.settled) return null;
  let wait = byCard.get(message.id);
  if (!wait) {
    const { request, label, own, external, maintained, phase } = data;
    wait = { request, label, own, external, maintained, phase, card: Promise.resolve(message.id) };
    waits.add(wait);
    byCard.set(message.id, wait);
  }
  return wait.settled ? null : wait;
}

// ---------------------------------------------------------------------------------------------------------------------
// La carte
// ---------------------------------------------------------------------------------------------------------------------

function contentOf(lines: string[], settled: boolean): string {
  const box = document.createElement('div');
  box.className = 'ces-later';
  for (const line of lines) {
    const row = document.createElement('p');
    row.textContent = line;
    box.append(row);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = BUTTON;
  button.textContent = text(settled ? 'Settled' : 'Open');
  button.toggleAttribute('disabled', settled);
  box.append(button);
  return box.outerHTML;
}

const post = (author: ActorDocument | null, content: string, flags: object = {}) =>
  ChatMessage.create({
    author: game.user!.id,
    speaker: ChatMessage.getSpeaker({ actor: author as never }),
    content,
    flags,
  } as never) as unknown as Promise<Message | undefined>;

const nameIn = (actor: string) => ({ name: actorAt(actor)?.name ?? '' });

const actionsOf = (actor: ActorDocument | null, uuids: string[] = []): string =>
  uuids
    .flatMap((uuid) => {
      const item = resolve(uuid) as unknown as ItemDocument | null;
      return item && actor ? [maintainedName(actor, item)] : [];
    })
    .join(', ');

async function postCard(wait: Wait): Promise<string | null> {
  const { request, label, own, external, maintained, phase } = wait;
  const infusions = [...own, ...external].flatMap((id): Infusion[] => {
    const found = findInfusion(id);
    return found ? [found] : [];
  });
  const names = { ...nameIn(request.actor), infusions: infusions.map(nameOf).join(', ') };
  const later: CardData = { request, label, own, external, maintained, phase, settled: false };
  const effects = actionsOf(actorAt(request.actor), maintained);
  const lines = [
    ...(infusions.length ? [text('Waiting', names), text('Deadline')] : []),
    ...(effects ? [text('WaitingMaintain', { ...names, effects }), text('DeadlineMaintain')] : []),
  ];
  const content = contentOf(lines, false);
  const message = await post(actorAt(request.actor), content, { [MODULE_ID]: { later } });
  return message?.id ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// L'attente, chez le MJ actif
// ---------------------------------------------------------------------------------------------------------------------

/** Les effets de cette attente qui n'ont pas été maintenus, et dont la fin est venue. */
function unkept({ request, maintained = [] }: Waiting): EffectDocument[] {
  const actor = actorAt(request.actor);
  const combat = game.combats!.get(request.combat!);
  if (!actor || !combat?.started || !maintained.length) return [];
  return endingIn(actor, combat.id!, request.data.round as number).filter(({ origin }) =>
    maintained.includes(origin!),
  );
}

/** Ils finissent, avant que les infusions ne dépensent ; ce qui s'en dit sur la carte. */
async function endUnkept(wait: Waiting): Promise<string | null> {
  const { phase = null, request } = wait;
  const over = unkept(wait).filter((effect) => {
    const from = readPhase(effect);
    return from === null || phase === null || phase >= from;
  });
  if (!over.length) return null;
  const effects = over.map(({ name }) => name).join(', ');
  await finish(over);
  return text('Ended', { ...nameIn(request.actor), effects });
}

/** La dépense, une seule fois ; une fenêtre encore ouverte se ferme. */
function settle(wait: Wait): Promise<void> {
  wait.settled ??= (async () => {
    wait.offer?.close();
    const { request, label } = wait;
    // La carte d'abord : présente, elle dira le résultat, et l'annonce le dit aux modules.
    const id = await wait.card;
    const shown = !!id && !!messages().get(id);
    // Décidée en auto : elle a lieu même si le MJ est repassé en manuel depuis.
    const ended = await endUnkept(wait);
    const event = spends(wait) ? await play(shown ? reported(request) : request, label) : null;
    if (id) {
      const over = !game.combats!.get(request.combat!)?.started;
      const nothing = () => text(over ? 'CombatOver' : 'Nothing', nameIn(request.actor));
      await messages()
        .get(id)
        ?.update({
          content: contentOf(
            ended || event ? [ended, event?.label].flatMap((line) => line ?? []) : [nothing()],
            true,
          ),
          [`flags.${MODULE_ID}.later.settled`]: true,
        });
      byCard.delete(id);
    }
  })()
    .catch(fail)
    .finally(() => waits.delete(wait));
  return wait.settled;
}

/** Ouvre la fenêtre ; validée, elle dépense ; fermée, elle laisse une carte, une seule par attente. */
function openFor(wait: Wait, author: ActorDocument, user?: UserDocument): void {
  const opened = offer(author, wait, user);
  wait.offer = opened;
  void opened.done.then((decided) => {
    // Réglée entre-temps, ou rouverte ailleurs.
    if (wait.settled || wait.offer !== opened) return;
    if (decided) return void settle(wait);
    delete wait.offer;
    wait.card ??= postCard(wait).then(
      (id) => {
        if (id) byCard.set(id, wait);
        return id;
      },
      (error: unknown) => {
        fail(error);
        return null;
      },
    );
  });
}

/** La fenêtre du début du tour : la file des tours n'attend pas. */
export function offerSpending(author: ActorDocument, waiting: Waiting): void {
  const { actor, combat, data } = waiting.request;
  // Le même tour rejoué après un retour en arrière : sa fenêtre ou sa carte attend déjà.
  const same = [...waits].some(
    ({ request, settled }) =>
      !settled &&
      request.actor === actor &&
      request.combat === combat &&
      request.data?.round === data?.round,
  );
  if (same) return;
  const wait: Wait = { ...waiting };
  waits.add(wait);
  openFor(wait, author);
}

/** Ce qui attendait encore à cette étape se dépense, sans rien réinfuser. */
export async function settleWaiting({ event }: StepContext): Promise<void> {
  // Après un rechargement, les cartes disent ce qui attend.
  for (const message of messages()) waitOf(message);
  for (const wait of [...waits]) if (closes(event, wait)) await settle(wait);
}

interface Refusal {
  refused: 'noRight' | 'settled' | 'unable' | 'busy';
  name?: string;
}

/** Un clic sur la carte. */
function reopen(id: string, user: UserDocument | undefined): Refusal | null {
  const message = messages().get(id);
  const data = cardOf(message);
  const author = data && actorAt(data.request.actor);
  if (!user || !data || !owns(user, author)) return { refused: 'noRight' };
  const wait = waitOf(message);
  if (!wait) return { refused: 'settled' };
  const combat = game.combats!.get(wait.request.combat!);
  // Plus rien à décider : la carte le dit.
  const left =
    unkept(wait).length > 0 || [...wait.own, ...wait.external].some((each) => findInfusion(each));
  if (!author || !combat?.started || !left) {
    void settle(wait);
    return { refused: 'settled' };
  }
  // Le MJ est revenu à un round précédent : ce tour-là n'a pas encore eu lieu.
  if (!canDecide(author) || (wait.request.data?.round as number) > combat.round) {
    return { refused: 'unable', name: author.name };
  }
  const { offer: open } = wait;
  if (open?.user.id === user.id) {
    open.show();
    return null;
  }
  // Deux fenêtres à la fois réinfuseraient deux fois.
  if (open?.user.active) return { refused: 'busy', name: open.user.name };
  openFor(wait, author, user);
  open?.close();
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Le bouton, chez tous
// ---------------------------------------------------------------------------------------------------------------------

/** Sans MJ, la dépense en attente ne se règle pas : une fois par attente. */
export const alertLater = (author: ActorDocument | null, key: string): Promise<void> =>
  alertNoGM({ cause: 'later', key: `later:${key}`, actors: [author] });

async function click(message: Message, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const gm = game.users!.activeGM as unknown as UserDocument | null;
    if (!gm) {
      const data = cardOf(message);
      return await alertLater(data && actorAt(data.request.actor), message.id);
    }
    const answer = (
      gm.isSelf
        ? reopen(message.id, game.user as unknown as UserDocument)
        : await gm.query(QUERY, { message: message.id }, { timeout: 30_000 })
    ) as Refusal | null;
    if (answer?.refused) {
      ui.notifications!.warn(text(`Refusal.${answer.refused}`, { name: answer.name ?? '' }));
    }
  } finally {
    button.disabled = false;
  }
}

export function registerLater(): void {
  config().queries[QUERY] = async (asked: { message: string }) => {
    const sender = await senderOf(asked);
    return reopen(asked.message, game.users!.get(sender ?? '') as unknown as UserDocument);
  };
  hooks().on('renderChatMessageHTML', (message: Message, html: HTMLElement) => {
    const button = html.querySelector<HTMLButtonElement>(`.${BUTTON}`);
    const data = button && cardOf(message);
    if (!button || !data) return;
    const mine = game.user!.isGM || actorAt(data.request.actor)?.isOwner === true;
    button.disabled = data.settled || !mine;
    button.addEventListener('click', () => void click(message, button).catch(fail));
  });
}
