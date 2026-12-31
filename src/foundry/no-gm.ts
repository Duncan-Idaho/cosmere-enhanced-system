// Sans MJ, rien ne se perd en silence (décisions de l'humain du 2026-12-30, #89 et #103) : quand son absence fait refuser un
// geste ou laisse un mauvais état, le socle poste une carte que tous les joueurs voient. Une seule par cause, tant qu'aucun
// MJ n'est revenu. Le client à qui la perte arrive la poste, et lui seul.
import type { NoGMCause, NoGMEvent } from '../api/types';
import { MODULE_ID } from '../constants';
import { hooks, logError, translate } from './environment';
import type { ActorDocument } from './types';

interface Message {
  id: string;
  flags: Record<string, { noGM?: { key?: string; over?: boolean } } | undefined>;
}

export interface Alert {
  cause: NoGMCause;
  /** Ce qui ne s'alerte qu'une fois. */
  key: string;
  /** Les personnages touchés. */
  actors: (ActorDocument | null)[];
  /** La clé du texte, quand celui de la cause ne dit pas ce qui se passe. */
  text?: string;
  /** De quoi remplir `CES.NoGM.<cause>` ; `names` est donné : les personnages touchés. */
  data?: Record<string, string>;
  /** Une ligne par chose à régler. */
  lines?: string[];
}

export const noGM = (): boolean => !game.users!.activeGM;

const messages = () => game.messages as unknown as Iterable<Message>;

const flagOf = (message: Message) => message.flags[MODULE_ID]?.noGM;

/** Les cartes en train de s'écrire chez ce client. */
const posting = new Set<string>();

const said = (key: string) =>
  [...messages()].some((message) => {
    const flag = flagOf(message);
    return flag?.key === key && !flag.over;
  });

function contentOf(rows: string[]): string {
  const box = document.createElement('div');
  box.className = 'ces-no-gm';
  for (const [index, row] of rows.entries()) {
    const line = document.createElement(index ? 'p' : 'h4');
    line.textContent = row;
    box.append(line);
  }
  return box.outerHTML;
}

async function post(alert: Alert): Promise<void> {
  const actors = [
    ...new Map(alert.actors.flatMap((actor) => (actor ? [[actor.uuid, actor]] : []))).values(),
  ];
  const names = actors.map(({ name }) => name).join(', ');
  const text = translate(`CES.NoGM.${alert.text ?? alert.cause}`, { names, ...alert.data });
  const lines = alert.lines ?? [];
  await ChatMessage.create({
    author: game.user!.id,
    speaker: ChatMessage.getSpeaker({ actor: (actors[0] ?? null) as never }),
    content: contentOf([translate('CES.NoGM.Title'), text, ...lines]),
    flags: { [MODULE_ID]: { noGM: { key: alert.key, over: false } } },
  } as never);
  const event: NoGMEvent = {
    cause: alert.cause,
    actors: actors.map(({ uuid }) => uuid),
    text: [text, ...lines].join('\n'),
    user: game.user!.id!,
  };
  hooks().callAll(`${MODULE_ID}.noGM`, event);
}

/** Rien quand un MJ est connecté. Une erreur est écrite en console : elle n'arrête aucune règle. */
export async function alertNoGM(alert: Alert): Promise<void> {
  if (!noGM() || posting.has(alert.key) || said(alert.key)) return;
  posting.add(alert.key);
  try {
    await post(alert);
  } catch (error) {
    logError('no GM alert', error);
  } finally {
    posting.delete(alert.key);
  }
}

/** Un MJ revient : ce qui se perdra après son départ s'alertera de nouveau. */
export function registerNoGM(): void {
  hooks().once('ready', () => {
    if (!game.user!.isGM) return;
    const updates = [...messages()].flatMap((message) => {
      const flag = flagOf(message);
      return flag && !flag.over
        ? [{ _id: message.id, [`flags.${MODULE_ID}.noGM.over`]: true }]
        : [];
    });
    if (!updates.length) return;
    (ChatMessage as unknown as { updateDocuments(updates: object[]): Promise<unknown> })
      .updateDocuments(updates)
      .catch((error: unknown) => logError('no GM alert', error));
  });
}
