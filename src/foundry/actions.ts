// Les actions du socle : un compendium (`packs-src/actions/`). Elles sont données avec le pack d'actions de base du
// système, ajoutées par le MJ à tous les personnages et adversaires, et prennent la langue de qui les ajoute.
import en from '../../lang/en.json';
import { MODULE_ID } from '../constants';
import { setChoice, choice } from '../settings/choices';
import { config, hooks, logError, translate } from './environment';
import { investitureOf } from './infusions/read';
import type { ActorDocument, ItemDocument } from './types';

const PACK = `${MODULE_ID}.actions`;
/** `system.id` du pack qu'on glisse sur un personnage pour lui donner les actions de base. */
const BASIC_ACTIONS_PACK = 'basic-actions-pack';

/** Une action par infusion (src/foundry/infusions/reinfuse.ts). */
export const REINFUSE = 'ces-reinfuse';

export const ACTIONS = {
  'ces-stand-up': 'standUp',
  'ces-regain-consciousness': 'regainConsciousness',
  'ces-treat-medicine': 'treatMedicine',
  [REINFUSE]: 'reinfuse',
  // Données par une surge (surge-actions.ts), jamais avec les autres.
  'ces-gravitation-flight': 'flight',
  'ces-gravitation-lash-opponent': 'lashOpponent',
  'ces-adhesion-full-lashing': 'fullLashing',
  'ces-tension-rigid-clothing': 'rigidClothing',
  'ces-illumination-disguising-another': 'disguisingAnother',
  // Une tuile sur la carte (infusions/tiles.ts).
  'ces-illumination-simple-illusion': 'simpleIllusion',
  // Données par un talent d'une surge : une zone (infusions/zones.ts).
  'ces-adhesion-adhesive-trap': 'adhesiveTrap',
  'ces-abrasion-reverse-abrasion': 'reverseAbrasion',
  'ces-tension-surface-tension': 'surfaceTension',
} as const;

const WORLD_TYPES = ['character', 'adversary'];

export interface PackAction extends ItemDocument {
  toObject(): Record<string, unknown>;
}

export async function packActions(): Promise<PackAction[]> {
  const documents = await game.packs!.get(PACK)!.getDocuments();
  return documents as unknown as PackAction[];
}

/** Ajoute à ce personnage les actions du pack qu'il n'a pas ; vrai s'il en manquait. */
async function grant(actor: ActorDocument): Promise<boolean> {
  const owned = new Set([...actor.items].map((item) => item.system.id));
  // Réinfuser ne sert qu'à qui a de l'investiture. Absente de la fiche, elle reste offerte par les fenêtres.
  const invested = (investitureOf(actor).max ?? 0) > 0;
  const missing = (await packActions()).filter(
    ({ system, flags }) =>
      !flags?.[MODULE_ID]?.surge && !owned.has(system.id) && (invested || system.id !== REINFUSE),
  );
  if (!missing.length) return false;
  await actor.createEmbeddedDocuments(
    'Item',
    missing.map((action) => action.toObject()),
  );
  return true;
}

async function grantAll(): Promise<void> {
  const actors = [...(game.actors as unknown as Iterable<ActorDocument>)].filter(({ type }) =>
    WORLD_TYPES.includes(type),
  );
  let count = 0;
  for (const actor of actors) if (await grant(actor)) count += 1;
  ui.notifications!.info(translate('CES.Offer.Done', { count: String(count) }));
}

/** La proposition au MJ : rien n'est ajouté sans son accord. */
async function offer(): Promise<void> {
  const { DialogV2 } = foundry.applications.api;
  const accepted = await DialogV2.confirm({
    window: { title: 'CES.Offer.Title' },
    content: translate('CES.Offer.Content'),
    modal: false,
    rejectClose: false,
  });
  if (accepted) await grantAll();
}

/** Au `ready` du MJ actif, une fois : le menu des réglages reste ensuite. */
export async function offerOnce(): Promise<void> {
  if (!game.users!.activeGM?.isSelf || choice('actionsOffered') === 'yes') return;
  const actors = [...(game.actors as unknown as Iterable<ActorDocument>)].filter(({ type }) =>
    WORLD_TYPES.includes(type),
  );
  if (!actors.length) return;
  await setChoice('actionsOffered', 'yes');
  await offer();
}

type Language = (typeof en)['CES']['Pack'];

/** Le compendium est en anglais : sur un personnage, l'action prend la langue de qui l'ajoute, sauf renommée. */
function localize(item: ItemDocument & { updateSource(changes: object): void }): void {
  const key = ACTIONS[item.system.id as keyof typeof ACTIONS] as keyof Language | undefined;
  if (!key || item.parent?.documentName !== 'Actor') return;
  // Le test d'une surge : sa compétence n'existe qu'avec le Handbook, le compendium ne peut pas la nommer.
  const power = (item.flags?.[MODULE_ID]?.surge as { power?: string } | undefined)?.power;
  const { skills } = config().COSMERE as unknown as { skills: Record<string, unknown> };
  if (power && power in skills && item.system.activation?.type === 'skill_test') {
    item.updateSource({ system: { skillTest: { skill: power } } });
  }
  if (item.name !== en.CES.Pack[key].Name) return;
  const description = translate(`CES.Pack.${key}.Description`);
  item.updateSource({
    name: translate(`CES.Pack.${key}.Name`),
    system: { description: { value: description, chat: description, short: description } },
  });
}

/** Le menu des réglages : la même proposition, quand le MJ le veut. */
function registerMenu(): void {
  const { ApplicationV2 } = foundry.applications.api;
  class AddActions extends ApplicationV2 {
    override render(): Promise<this> {
      offer().catch((error: unknown) => logError('actions', error));
      return Promise.resolve(this);
    }
  }
  game.settings!.registerMenu(MODULE_ID, 'addActions', {
    name: 'CES.Offer.Title',
    label: 'CES.Offer.Open',
    hint: 'CES.Offer.Hint',
    icon: 'fa-solid fa-person-rays',
    type: AddActions as never,
    restricted: true,
  });
}

export function registerActions(): void {
  registerMenu();
  const { on } = hooks();
  on('preCreateItem', localize);
  on('createItem', (item: ItemDocument, _options: object, user: string) => {
    const actor = item.parent;
    if (user !== game.user!.id || item.system.id !== BASIC_ACTIONS_PACK) return;
    if (actor?.documentName !== 'Actor') return;
    grant(actor).catch((error: unknown) => logError('actions', error));
  });
}
