// Les actions du pack qu'une surge donne d'office (issue #95) : ajoutées quand le personnage reçoit le pouvoir, retirées quand
// il le perd, personnages déjà en jeu compris. Ce qui les relie à une surge est écrit sur l'action du pack (drapeau interne
// `surge`). Le drapeau interne `surgeActions` du personnage liste celles qu'il a déjà reçues : une action supprimée exprès ne
// revient pas.
import { fingerprint } from '../catalog/fingerprint';
import { MODULE_ID } from '../constants';
import { settle } from '../rules/surge-actions';
import { packActions, type PackAction } from './actions';
import { hooks, isAuthor, logError } from './environment';
import { hasTalent } from './talents';
import type { ActorDocument, ItemDocument } from './types';

const SETTING = 'surgeActions';
const MARKS = 'surgeActions';
/** Sur l'action ajoutée : elle vient du socle, qui peut la retirer. */
const GRANTED = 'granted';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.surgeActions': boolean;
  }
}

/** Le drapeau `surge` d'une action du pack. */
export interface SurgeLink {
  /** Le `system.id` du pouvoir. */
  power: string;
  /** L'empreinte de l'action du livre : un adversaire peut n'avoir qu'elle. */
  action: string;
  /** L'empreinte du talent qu'il faut en plus du pouvoir : l'action est celle de ce talent. */
  talent?: string;
  /** L'empreinte du talent sans lequel plusieurs cibles ne s'infusent pas en combat. */
  inCombat?: string;
}

export const surgeOf = (item: ItemDocument): SurgeLink | null =>
  (item.flags?.[MODULE_ID]?.surge as SurgeLink | undefined) ?? null;

const isPower = ({ type }: ItemDocument) => type === 'power';

/** Il a le pouvoir ; un adversaire peut n'avoir que l'action du livre. */
const holds = (actor: ActorDocument, { power, action, talent }: SurgeLink): boolean =>
  [...actor.items].some(
    (item) =>
      (isPower(item) && item.system.id === power && (!talent || hasTalent(actor)(talent))) ||
      (actor.type === 'adversary' &&
        item.type === 'action' &&
        !!item.system.id &&
        fingerprint(item.system.id) === action),
  );

const isGranted = (item: ItemDocument) => item.flags?.[MODULE_ID]?.[GRANTED] === true;

async function sync(actor: ActorDocument, linked: PackAction[]): Promise<void> {
  const items = [...actor.items].filter(({ type }) => type === 'action');
  const ids = (list: ItemDocument[]) => new Set(list.flatMap(({ system }) => system.id ?? []));
  const flag = actor.flags[MODULE_ID]?.[MARKS];
  const marked = new Set(Array.isArray(flag) ? (flag as string[]) : []);
  // Ce qui donne l'action : le pouvoir, ou le pouvoir et son talent.
  const links = linked.map((action) => {
    const surge = surgeOf(action)!;
    const power = surge.talent ? `${surge.power}:${surge.talent}` : surge.power;
    return { id: action.system.id!, surge, power };
  });
  const { add, remove, mark, unmark } = settle(
    links.map(({ id, power }) => ({ id, power })),
    {
      enabled: game.settings!.get(MODULE_ID, SETTING),
      powers: new Set(links.filter(({ surge }) => holds(actor, surge)).map(({ power }) => power)),
      owned: ids(items),
      granted: ids(items.filter(isGranted)),
      marked,
    },
  );
  if (mark.length || unmark.length) {
    const next = [...marked, ...mark].filter((id) => !unmark.includes(id));
    // D'abord la trace : deux passages rapprochés n'ajoutent pas deux fois.
    await actor.update({ [`flags.${MODULE_ID}.${MARKS}`]: next });
  }
  if (remove.length) {
    const gone = items.filter((item) => isGranted(item) && remove.includes(item.system.id ?? ''));
    await actor.deleteEmbeddedDocuments(
      'Item',
      gone.map(({ id }) => id),
    );
  }
  if (add.length) {
    const made = linked
      .filter(({ system }) => add.includes(system.id!))
      .map((action) => {
        const data = action.toObject() as { flags: Record<string, object> };
        return {
          ...data,
          flags: { ...data.flags, [MODULE_ID]: { ...data.flags[MODULE_ID], [GRANTED]: true } },
        };
      });
    await actor.createEmbeddedDocuments('Item', made);
  }
}

/** Un passage après l'autre : chacun relit ce que le précédent a écrit. */
let last: Promise<unknown> = Promise.resolve();
function settleActors(actors: () => ActorDocument[]): Promise<unknown> {
  last = last.then(async () => {
    const linked = (await packActions()).filter(surgeOf);
    for (const actor of actors()) {
      try {
        await sync(actor, linked);
      } catch (error) {
        logError(`surge actions ${actor.uuid}`, error);
      }
    }
  });
  last = last.catch((error: unknown) => logError('surge actions', error));
  return last;
}

/** Les personnages du monde ; un jeton non lié suit le sien. */
function everyone(): ActorDocument[] {
  const actors = [...(game.actors as unknown as Iterable<ActorDocument>)];
  return actors.filter(({ type }) => type === 'character' || type === 'adversary');
}

/** Par le MJ actif, au `ready` (personnages déjà en jeu, et ce qui a changé sans le module) et au changement du réglage. */
export async function settleEveryone(): Promise<void> {
  if (game.users!.activeGM?.isSelf) await settleActors(everyone);
}

export function registerSurgeActions(): void {
  game.settings!.register(MODULE_ID, SETTING, {
    name: 'CES.SurgeActions.Name',
    hint: 'CES.SurgeActions.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => void settleEveryone(),
  });
  const { on } = hooks();
  for (const hook of ['createItem', 'deleteItem']) {
    on(hook, (item: ItemDocument, _options: object, user: string) => {
      const actor = item.parent;
      if (!isAuthor(user) || actor?.documentName !== 'Actor') return;
      const counts = isPower(item) || item.type === 'talent';
      if (!counts && !(actor.type === 'adversary' && item.type === 'action')) return;
      void settleActors(() => [actor]);
    });
  }
  // Un personnage importé ou copié arrive avec ses objets, sans annonce pour chacun.
  on('createActor', (actor: ActorDocument, _options: object, user: string) => {
    if (isAuthor(user) && [...actor.items].length) void settleActors(() => [actor]);
  });
}
