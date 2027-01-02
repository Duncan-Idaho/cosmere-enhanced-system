// Les actions du pack qu'une surge donne d'office (issue #95) : ajoutées quand le personnage reçoit le pouvoir, retirées quand
// il le perd, personnages déjà en jeu compris. Ce qui les relie à une surge est écrit sur l'action du pack (drapeau interne
// `surge`). Le drapeau interne `surgeActions` du personnage liste celles qu'il a déjà reçues : une action supprimée exprès ne
// revient pas. « Réinfuser », qui sert à toutes les surges, suit la même règle.
//
// Sur la fiche, chacune est sous sa surge (#141), par la relation « parent » du système vers le pouvoir : il tient alors
// l'autre sens lui-même. Le drapeau interne `filed` de l'action dit qu'elle l'a été.
import { fingerprint } from '../catalog/fingerprint';
import { MODULE_ID } from '../constants';
import { filing, type Parent, settle, settleReinfuse } from '../rules/surge-actions';
import {
  canReinfuse,
  grantedData,
  GRANTED,
  isRemovableReinfuse,
  isSurge,
  packActions,
  REINFUSE,
  type PackAction,
} from './actions';
import { choice, setChoice } from '../settings/choices';
import { hooks, isAuthor, logError } from './environment';
import { hasTalent } from './talents';
import type { ActorDocument, ItemDocument } from './types';

const SETTING = 'surgeActions';
const MARKS = 'surgeActions';
const FILED = 'filed';
const SYSTEM = 'cosmere-rpg';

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

const isAction = ({ type }: ItemDocument) => type === 'action';
const powerOf = (items: readonly ItemDocument[], id: string) =>
  items.find((item) => isPower(item) && item.system.id === id);

type Relation = Parent & { type: string; removalPolicy?: string };
/** La collection du système : un objet, une entrée par relation. */
const relationsOf = ({ system }: ItemDocument): Record<string, Relation> =>
  (system as { relationships?: Record<string, Relation> }).relationships ?? {};

/** Les écritures qui rangent une action sous ce pouvoir : la relation, et son origine comme le système la note. */
function filed(power: ItemDocument, id = foundry.utils.randomID()) {
  return {
    [`system.relationships.${id}`]: {
      id,
      type: 'parent',
      itemType: 'power',
      uuid: power.uuid,
      removalPolicy: 'keep',
    },
    [`flags.${SYSTEM}.meta.origin`]: { type: 'power', id: power.system.id },
    [`flags.${MODULE_ID}.${FILED}`]: true,
  };
}

/** Range sous leur surge les actions de surge que le personnage a déjà, sans les recréer. */
async function file(actor: ActorDocument, linked: PackAction[]): Promise<void> {
  const items = [...actor.items];
  const powers = new Set(items.filter(isPower).map(({ uuid }) => uuid));
  for (const action of linked) {
    const { power: surge } = surgeOf(action)!;
    const power = powerOf(items, surge);
    if (!power) continue;
    for (const item of items.filter(
      (each) => isAction(each) && each.system.id === action.system.id,
    )) {
      const relations = relationsOf(item);
      const wanted = filing({
        parents: Object.values(relations).filter(({ type }) => type === 'parent'),
        power: power.uuid,
        owned: powers,
        filed: item.flags?.[MODULE_ID]?.[FILED] === true,
        token: actor.isToken,
      });
      if (wanted.do === 'mark') await item.update({ [`flags.${MODULE_ID}.${FILED}`]: true });
      if (wanted.do === 'add') await item.update(filed(power));
      if (wanted.do === 'repoint') {
        // Le pouvoir copié vise lui aussi l'action de l'original. Sans `diff`, les hooks du système reçoivent la relation entière.
        const updates: object[] = [{ _id: item.id, ...filed(power, wanted.id) }];
        const back = relationsOf(power)[wanted.id];
        if (back) {
          updates.push({
            _id: power.id,
            [`system.relationships.${wanted.id}`]: { ...plain(back), uuid: item.uuid },
          });
        }
        await (actor as unknown as ItemDocument).updateEmbeddedDocuments('Item', updates, {
          diff: false,
        });
      }
    }
  }
}

const plain = ({ id, type, itemType, uuid, removalPolicy }: Relation): Relation => ({
  id,
  type,
  itemType,
  uuid,
  removalPolicy,
});

interface Pass {
  /** Le personnage vient de recevoir une surge. */
  gaining?: boolean;
  /** Le passage unique sur les ajouts d'avant la 1.24.0, qui ne se marquaient pas. */
  unmarked?: boolean;
}

async function sync(actor: ActorDocument, linked: PackAction[], pass: Pass): Promise<void> {
  const items = [...actor.items];
  const actions = items.filter(isAction);
  const ids = (list: ItemDocument[]) => new Set(list.flatMap(({ system }) => system.id ?? []));
  const flag = actor.flags[MODULE_ID]?.[MARKS];
  const marked = new Set(Array.isArray(flag) ? (flag as string[]) : []);
  const enabled = game.settings!.get(MODULE_ID, SETTING);
  // Ce qui donne l'action : le pouvoir, ou le pouvoir et son talent.
  const links = linked.map((action) => {
    const surge = surgeOf(action)!;
    const power = surge.talent ? `${surge.power}:${surge.talent}` : surge.power;
    return { id: action.system.id!, surge, power };
  });
  const { add, remove, mark, unmark } = settle(
    links.map(({ id, power }) => ({ id, power })),
    {
      enabled,
      powers: new Set(links.filter(({ surge }) => holds(actor, surge)).map(({ power }) => power)),
      owned: ids(actions),
      granted: ids(actions.filter(isGranted)),
      marked,
    },
  );
  const gone = actions.filter((item) => isGranted(item) && remove.includes(item.system.id ?? ''));

  // « Réinfuser » : d'après ce qui restera au personnage, ce qui arrive compris.
  const reinfuse = actions.filter(({ system }) => system.id === REINFUSE);
  const removable: ItemDocument[] = [];
  for (const item of reinfuse) {
    if (await isRemovableReinfuse(item, pass.unmarked)) removable.push(item);
  }
  const wanted = settleReinfuse({
    enabled,
    can: add.length > 0 || canReinfuse(items.filter((item) => !gone.includes(item))),
    owned: reinfuse.length > 0,
    removable: removable.length > 0,
    marked: marked.has(REINFUSE),
    // Les actions d'une surge qui arrivent comptent aussi : un adversaire n'a que l'action du livre.
    gaining: pass.gaining === true || add.length > 0,
  });
  if (wanted === 'add') add.push(REINFUSE);
  if (wanted === 'remove') gone.push(...removable);
  if (wanted === 'add' || wanted === 'mark') mark.push(REINFUSE);
  if (wanted === 'remove' || wanted === 'unmark') unmark.push(REINFUSE);

  if (mark.length || unmark.length) {
    const next = [...marked, ...mark].filter((id) => !unmark.includes(id));
    // D'abord la trace : deux passages rapprochés n'ajoutent pas deux fois.
    await actor.update({ [`flags.${MODULE_ID}.${MARKS}`]: next });
  }
  if (gone.length) {
    await actor.deleteEmbeddedDocuments(
      'Item',
      gone.map(({ id }) => id),
    );
  }
  if (add.length) {
    const made = (await packActions())
      .filter(({ system }) => add.includes(system.id!))
      .map((action) => {
        const data = grantedData(action);
        const surge = surgeOf(action);
        const power = surge && powerOf(items, surge.power);
        return power
          ? foundry.utils.mergeObject(data, foundry.utils.expandObject(filed(power)))
          : data;
      });
    await actor.createEmbeddedDocuments('Item', made);
  }
  if (enabled) await file(actor, linked);
}

/** Un passage après l'autre : chacun relit ce que le précédent a écrit. */
let last: Promise<unknown> = Promise.resolve();
function settleActors(actors: () => ActorDocument[], pass: Pass = {}): Promise<unknown> {
  last = last.then(async () => {
    const linked = (await packActions()).filter(surgeOf);
    for (const actor of actors()) {
      try {
        await sync(actor, linked, pass);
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
  if (!game.users!.activeGM?.isSelf) return;
  const unmarked = choice('reinfuseSorted') !== 'yes';
  await settleActors(everyone, { unmarked });
  if (unmarked) await setChoice('reinfuseSorted', 'yes');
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
      if (!isPower(item) && item.type !== 'talent' && item.type !== 'action') return;
      const gaining = hook === 'createItem' && isSurge(item);
      void settleActors(() => [actor], { gaining });
    });
  }
  // Un personnage importé ou copié arrive avec ses objets, sans annonce pour chacun.
  on('createActor', (actor: ActorDocument, _options: object, user: string) => {
    if (isAuthor(user) && [...actor.items].length) void settleActors(() => [actor]);
  });
}
