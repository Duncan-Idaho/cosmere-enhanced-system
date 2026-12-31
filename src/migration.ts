// La migration depuis les modules d'origine : faite une fois par le MJ actif. SEUL fichier du socle qui lit les données
// d'un autre module : leurs réglages, repris dans `automation`, et leurs drapeaux d'effet.
import type { AutomationSetting, RuleId } from './api/types';
import { MODULE_ID } from './constants';
import { effectCopy } from './foundry/action-apply';
import { packActions, REINFUSE, type PackAction } from './foundry/actions';
import { usedEffects } from './foundry/catalog';
import { generation } from './foundry/environment';
import { VISION_FLAG } from './foundry/vision';
import { currentStart } from './foundry/start';
import type { StanceOnUse } from './rules/stance-use';
import type {
  ActorDocument,
  CombatDocument,
  EffectDocument,
  ItemDocument,
  TokenDocument,
} from './foundry/types';
import { type ChoiceKey, type ChoiceValue, isChoice, setChoice } from './settings/choices';
import {
  automation,
  formatVersion,
  setAutomation,
  setFormatVersion,
  setTakenOver,
  SHEET,
  takenOver,
} from './settings/settings';

const CARDS = 'cosmere-advanced-cards';
const ENCOUNTERS = 'cosmere-advanced-encounters';
const SPHERES = 'cosmere-stormlight-spheres';

export interface OldWorld {
  /** Le module d'origine est-il actif dans ce monde ? */
  active(module: string): boolean;
  /** La valeur enregistrée d'un réglage de monde (`module.clé`), ou `undefined`. */
  stored(key: string): unknown;
}

/**
 * Les règles qu'un module d'origine appliquait sans clic, en auto. Ce qu'il ne faisait que par un bouton (santé à 0,
 * retour à la vie) reste en manuel, comme `speed.net` : aucun module ne changeait la vitesse de la fiche.
 * Un module inactif ne compte pas, même s'il a laissé des réglages : il ne changeait rien au jeu.
 */
export function takeover(world: OldWorld): AutomationSetting['rules'] {
  const rules: AutomationSetting['rules'] = {};
  /** La valeur d'un réglage d'un module actif, avec son défaut d'origine ; `undefined` sinon. */
  const read = (module: string, key: string, fallback: unknown): unknown =>
    world.active(module) ? (world.stored(`${module}.${key}`) ?? fallback) : undefined;
  const auto = (applied: boolean, ...ids: RuleId[]) => {
    if (applied) for (const id of ids) rules[id] = 'auto';
  };

  const conditions = read(CARDS, 'conditions', true) === true;
  auto(conditions, 'exhausted.longRest', 'braced.end', 'action.use');
  auto(read(CARDS, 'standUp', true) === true, 'action.use');
  auto(read(CARDS, 'injuryEffect', true) === true, 'injury.state');
  auto(
    read(CARDS, 'stances', true) === true && read(CARDS, 'stancesEndWithCombat', true) === true,
    'stance.combatEnd',
  );

  auto(read(ENCOUNTERS, 'conditionsApplyToActions', true) === true, 'surprised.turnEnd');
  auto(read(ENCOUNTERS, 'afflictedDamage', true) === true, 'afflicted.turnEnd');
  auto(read(ENCOUNTERS, 'empoweredRefillInvestiture', true) === true, 'empowered.refill');
  auto(read(ENCOUNTERS, 'disorientedVision', false) === true, 'disoriented.vision');

  // `long` (au repos long seulement) est un choix à part, repris par l'étape 3. `short` et `both` valaient `rest`.
  const empowered = read(SPHERES, 'restEmpowered', 'rest');
  auto(empowered !== undefined && empowered !== 'never' && empowered !== 'long', 'empowered.rest');

  return rules;
}

/**
 * Le réglage `stances` du module de cartes commandait aussi la prise de posture par l'action d'un talent. `action.use`
 * a d'autres sources : une table qui avait coupé les postures ne doit pas les voir se prendre seules, ni l'inverse.
 * `null` : la règle suffit à dire la même chose.
 */
export function stanceTakeover(
  world: OldWorld,
  rules: AutomationSetting['rules'],
): StanceOnUse | null {
  if (!world.active(CARDS)) return null;
  if (world.stored(`${CARDS}.stances`) === false) return 'never';
  return rules['action.use'] === 'auto' ? null : 'always';
}

/**
 * À la fin de quel tour d'un boss Afflicted agissait, quand Advanced Encounters est actif et que ce choix a été
 * enregistré ; `undefined` sinon : le défaut du socle est le même.
 */
export function bossTurns(world: OldWorld): ChoiceValue<'afflictedBossTurns'> | undefined {
  if (!world.active(ENCOUNTERS)) return undefined;
  const value = world.stored(`${ENCOUNTERS}.afflictedBossTurns`);
  return isChoice('afflictedBossTurns', value)
    ? (value as ChoiceValue<'afflictedBossTurns'>)
    : undefined;
}

/** Le réglage est-il encore celui que l'étape 1 a écrit ? */
export function untouched(current: AutomationSetting, taken: AutomationSetting['rules']): boolean {
  const ids = Object.keys({ ...current.rules, ...taken }) as RuleId[];
  return current.default === 'manual' && ids.every((id) => current.rules[id] === taken[id]);
}

/** Le repos long seul finissait Empowered (`cosmere-stormlight-spheres`) ; les autres valeurs ne sont pas un choix. */
export const longRestOnly = (world: OldWorld): boolean =>
  world.active(SPHERES) && world.stored(`${SPHERES}.restEmpowered`) === 'long';

/** Le Surprised d'une blessure ne valait qu'au début des rencontres (`cosmere-advanced-cards`). */
export const surprisedAtCombat = (world: OldWorld): boolean =>
  world.active(CARDS) && world.stored(`${CARDS}.injurySurprised`) === 'combat';

/** Le module de cartes lisait Afflicted dans le texte d'un pouvoir, pour un bouton (`afflictedButton`, actif d'origine). */
export const readsText = (world: OldWorld): boolean =>
  world.active(CARDS) && world.stored(`${CARDS}.afflictedButton`) !== false;

/** Le module de cartes avait un réglage par greffe de la fiche ; le socle n'en a qu'un : coupé si les deux l'étaient. */
export const sheetOff = (world: OldWorld): boolean =>
  world.active(CARDS) &&
  world.stored(`${CARDS}.valuedConditions`) === false &&
  world.stored(`${CARDS}.shardbladeInjury`) === false;

/** Les modules dont le socle reprend les réglages. */
export const ORIGINS: readonly string[] = [CARDS, ENCOUNTERS, SPHERES];

/** Les réglages du socle que donne un monde : les règles en auto, les choix, et les greffes de la fiche coupées. */
export interface Taken {
  rules: AutomationSetting['rules'];
  choices: { [K in ChoiceKey]?: ChoiceValue<K> };
  sheetOff: boolean;
}

/**
 * Tout ce que les étapes de format reprennent des réglages, en une fois : pour un module d'origine activé après le
 * premier lancement du socle (`world` réduit à ce module). Le repos long seul met `empowered.rest` en auto avec son
 * choix.
 */
export function settingsTakeover(world: OldWorld): Taken {
  const rules = takeover(world);
  const choices: Taken['choices'] = {};
  const turns = bossTurns(world);
  if (turns) choices.afflictedBossTurns = turns;
  if (surprisedAtCombat(world)) choices.injurySurprised = 'combat';
  if (longRestOnly(world)) {
    choices.empoweredRest = 'long';
    rules['empowered.rest'] = 'auto';
  }
  const stance = stanceTakeover(world, rules);
  if (stance) choices.stanceOnUse = stance;
  if (readsText(world)) choices.catalogText = 'on';
  if (rules['action.use'] === 'auto') choices.catalogApply = 'announce';
  return { rules, choices, sheetOff: sheetOff(world) };
}

/** Les modules d'origine actifs dont les réglages n'ont pas encore été repris. */
export const pendingOrigins = (taken: readonly string[], active: (id: string) => boolean) =>
  ORIGINS.filter((id) => active(id) && !taken.includes(id));

/** Les actions d'un module d'origine, devenues celles du socle (`system.id`). */
const ACTION_IDS: Record<string, string> = {
  'cac-stand-up': 'ces-stand-up',
  'cac-treat-medicine': 'ces-treat-medicine',
};

/** Ce qu'une macro peut citer : les identifiants, et les UUID de leur compendium. */
const CITED: [string, string][] = [
  [`${CARDS}.actions.Item.cacStandUpAction`, `${MODULE_ID}.actions.Item.cesStandUpAction`],
  [`${CARDS}.actions.Item.cacTreatMedicine`, `${MODULE_ID}.actions.Item.cesTreatMedicine`],
  ...Object.entries(ACTION_IDS),
];

/** La commande d'une macro aux identifiants du socle ; `null` : rien à changer. */
export function convertCommand(command: string): string | null {
  const next = CITED.reduce((text, [old, ours]) => text.replaceAll(old, ours), command);
  return next === command ? null : next;
}

/** Le `system.id` du socle pour une action d'un module d'origine ; `undefined` sinon. */
export const convertedId = (systemId: string | undefined): string | undefined =>
  ACTION_IDS[systemId ?? ''];

interface OwnedItem extends ItemDocument {
  update(data: object): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
}

/**
 * L'objet garde son identifiant de document, que les macros de la barre citent : il prend celui du socle, ce que dit
 * son drapeau `action`, et les effets que son usage pose.
 */
async function convertAction(item: OwnedItem, actions: PackAction[]): Promise<void> {
  const id = convertedId(item.system.id);
  if (!id) return;
  const source = actions.find(({ system }) => system.id === id)!;
  const flag = source.flags?.[MODULE_ID]?.action;
  // Les effets d'abord : l'ancien identifiant, changé en dernier, désigne l'objet tant qu'il n'est pas converti en
  // entier. Une migration interrompue ici reprend cet objet au chargement suivant.
  const effects = usedEffects(source);
  if (effects.length && !usedEffects(item).length) {
    const data = effects.map((effect) => effect.toObject());
    await item.createEmbeddedDocuments('ActiveEffect', data, { keepId: true });
  }
  await item.update({ 'system.id': id, ...(flag ? { [`flags.${MODULE_ID}.action`]: flag } : {}) });
}

/** Les objets du monde, ceux des personnages et des jetons non liés, puis les macros. */
async function convertActions(): Promise<void> {
  const { items, actors, scenes, macros } = game as unknown as {
    items: Iterable<OwnedItem>;
    actors: Iterable<{ items: Iterable<OwnedItem> }>;
    scenes: Iterable<{ tokens: Iterable<TokenDocument & { actorLink: boolean }> }>;
    macros: Iterable<{ command: string; update(data: object): Promise<unknown> }>;
  };
  const owned = [
    ...items,
    ...[...actors].flatMap((actor) => [...actor.items]),
    ...[...scenes].flatMap(({ tokens }) =>
      [...tokens].flatMap(({ actorLink, actor }) =>
        !actorLink && actor ? [...(actor.items as Iterable<OwnedItem>)] : [],
      ),
    ),
  ];
  const old = owned.filter(({ system }) => convertedId(system.id));
  if (old.length) {
    const actions = await packActions();
    for (const item of old) await convertAction(item, actions);
  }
  for (const macro of macros) {
    const command = convertCommand(macro.command);
    if (command !== null) await macro.update({ command });
  }
}

/** Ce qui levait le voile d'une voie radieuse dans « Réinfuser » (#115), et ce qui le remplace. */
const UNVEILED: [string, string][] = [
  ['within the range of your spren bond', 'within 30 feet, further with some talents'],
  ['à la portée de votre lien de spren', 'à 30 pieds au plus, davantage avec certains talents'],
];

/** La description d'une copie, la phrase remplacée et le reste gardé ; `null` : rien à changer. */
export function unveiledDescription(description: object | undefined): object | null {
  let changed = false;
  const entries = Object.entries(description ?? {}).map(([key, text]) => {
    if (typeof text !== 'string') return [key, text];
    const next = UNVEILED.reduce((out, [old, now]) => out.replace(old, now), text);
    changed ||= next !== text;
    return [key, next];
  });
  return changed ? (Object.fromEntries(entries) as object) : null;
}

/** Les copies de « Réinfuser » : monde et personnages, puis les jetons non liés, qui héritent. */
async function unveilReinfuse(): Promise<void> {
  const { items, actors, scenes } = game as unknown as {
    items: Iterable<OwnedItem>;
    actors: Iterable<{ items: Iterable<OwnedItem> }>;
    scenes: Iterable<{ tokens: Iterable<TokenDocument & { actorLink: boolean }> }>;
  };
  const unveil = async (owned: Iterable<OwnedItem>) => {
    for (const item of owned) {
      if (item.system.id !== REINFUSE) continue;
      const description = unveiledDescription(item.system.description as object | undefined);
      if (description) await item.update({ system: { description } });
    }
  };
  await unveil(items);
  for (const actor of actors) await unveil(actor.items);
  for (const { tokens } of scenes) {
    for (const { actorLink, actor } of tokens) {
      if (!actorLink && actor) await unveil(actor.items as Iterable<OwnedItem>);
    }
  }
}

/** Drapeau de combattant d'Advanced Encounters : pieds retirés à sa vitesse depuis qu'il s'est relevé. */
const STAND_UP_PENALTY = 'standUpSpeedPenalty';

/** Le malus en cours devient l'effet de vitesse du socle, qui finira au début de son prochain tour. */
async function convertPenalties(): Promise<void> {
  const combats = game.combats as unknown as Iterable<CombatDocument>;
  const done = new Set<string>();
  for (const combat of combats) {
    for (const combatant of combat.combatants) {
      const penalty = combatant.flags[ENCOUNTERS]?.[STAND_UP_PENALTY];
      if (penalty === undefined) continue;
      const { actor } = combatant;
      // Les deux combattants d'un boss portent le même drapeau : un seul effet.
      if (actor && typeof penalty === 'number' && penalty > 0 && !done.has(actor.uuid)) {
        done.add(actor.uuid);
        await poseSpeedPenalty(actor, penalty, { ...currentStart(actor), combatant: combatant.id });
      }
      const { key, value } = removal();
      await combatant.update({ flags: { [ENCOUNTERS]: { [key(STAND_UP_PENALTY)]: value } } });
    }
  }
}

async function poseSpeedPenalty(
  actor: ActorDocument,
  feet: number,
  start: ReturnType<typeof currentStart>,
): Promise<void> {
  const action = (await packActions()).find(({ system }) => system.id === 'ces-stand-up')!;
  const [effect] = usedEffects(action);
  const data = effect && effectCopy(effect, action.uuid, start);
  if (!data) return;
  // Déjà posé par une migration interrompue avant le retrait du drapeau : pas deux fois.
  const posed = [...actor.effects].some(
    (other) => other.origin === action.uuid && other.flags[MODULE_ID]?.applied === effect.id,
  );
  if (posed) return;
  const changes = (data.changes ?? (data.system as { changes?: object[] }).changes) as {
    value: unknown;
  }[];
  for (const change of changes) change.value = generation() < 14 ? String(-feet) : -feet;
  await actor.createEmbeddedDocuments('ActiveEffect', [data], { keepId: true });
}

/** Les réglages d'un module qui ne les déclare plus ne se lisent que dans le stockage du monde. */
function storedSetting(key: string): unknown {
  const storage = game.settings!.storage.get('world') as unknown as {
    getSetting(key: string): { value: unknown } | undefined;
  };
  return storage.getSetting(key)?.value;
}

/**
 * Le drapeau d'un effet posé par `cosmere-advanced-cards` : son montant passe dans celui du socle, et le reste s'en va.
 * Enhanced et Diminished se lisent dans leur changement d'attribut, Braced dans l'état : rien à garder. `null` : rien
 * à convertir.
 */
export function effectFlags(
  effect: Pick<EffectDocument, 'statuses' | 'flags'>,
  removal: () => { key(name: string): string; value: unknown },
): Record<string, object> | null {
  const old = effect.flags[CARDS];
  const obsolete = ['value', 'braced'].filter((key) => old?.[key] !== undefined);
  if (!obsolete.length) return null;
  const { key, value } = removal();
  const kept = ['afflicted', 'depleted'].some((status) => effect.statuses.has(status));
  const moved = kept && old!.value && effect.flags[MODULE_ID]?.value === undefined;
  return {
    [CARDS]: Object.fromEntries(obsolete.map((name) => [key(name), value])),
    ...(moved ? { [MODULE_ID]: { value: old!.value } } : {}),
  };
}

/** Comment on supprime une clé : l'opérateur de Foundry 14, ou le préfixe d'avant. */
function removal() {
  if (generation() < 14) return { key: (name: string) => `-=${name}`, value: null };
  const { operators } = foundry.data as unknown as {
    operators: { ForcedDeletion: new () => object };
  };
  return { key: (name: string) => name, value: new operators.ForcedDeletion() };
}

interface EffectParent {
  effects: Iterable<EffectDocument>;
  items?: Iterable<EffectParent>;
  updateEmbeddedDocuments: ActorDocument['updateEmbeddedDocuments'];
}

async function convertEffects(parent: EffectParent): Promise<void> {
  const updates = [...parent.effects].flatMap((effect) => {
    const flags = effectFlags(effect, removal);
    return flags ? [{ _id: effect.id, flags }] : [];
  });
  if (updates.length) await parent.updateEmbeddedDocuments('ActiveEffect', updates);
  for (const item of parent.items ?? []) await convertEffects(item);
}

/** Les objets et les personnages du monde, puis les jetons non liés, qui héritent de leur personnage. */
async function convertWorld(): Promise<void> {
  const { items, actors, scenes } = game as unknown as {
    items: Iterable<EffectParent>;
    actors: Iterable<EffectParent>;
    scenes: Iterable<{ tokens: Iterable<TokenDocument & { actorLink: boolean }> }>;
  };
  for (const parent of [...items, ...actors]) await convertEffects(parent);
  for (const { tokens } of scenes) {
    for (const { actorLink, actor } of tokens) {
      if (!actorLink && actor) await convertEffects(actor as unknown as EffectParent);
    }
  }
}

/** Le drapeau d'un jeton dont Advanced Encounters a réduit la vision (Disoriented) : il passe au socle, qui la remettra. */
export function tokenFlags(
  token: { flags: Record<string, Record<string, unknown> | undefined> },
  removal: () => { key(name: string): string; value: unknown },
): Record<string, object> | null {
  const old = token.flags[ENCOUNTERS]?.[VISION_FLAG];
  if (old === undefined) return null;
  const { key, value } = removal();
  const kept = token.flags[MODULE_ID]?.[VISION_FLAG] !== undefined;
  return {
    [ENCOUNTERS]: { [key(VISION_FLAG)]: value },
    ...(kept ? {} : { [MODULE_ID]: { [VISION_FLAG]: old } }),
  };
}

async function convertTokens(): Promise<void> {
  const { scenes } = game as unknown as {
    scenes: Iterable<{
      tokens: Iterable<{ id: string; flags: Record<string, Record<string, unknown> | undefined> }>;
      updateEmbeddedDocuments(type: string, data: object[]): Promise<unknown>;
    }>;
  };
  for (const scene of scenes) {
    const updates = [...scene.tokens].flatMap((token) => {
      const flags = tokenFlags(token, removal);
      return flags ? [{ _id: token.id, flags }] : [];
    });
    if (updates.length) await scene.updateEmbeddedDocuments('Token', updates);
  }
}

const isActive = (id: string) => game.modules!.get(id)?.active === true;

const oldWorld = (): OldWorld => ({ active: isActive, stored: storedSetting });

/**
 * Un module d'origine absent ou coupé au premier lancement du socle n'a pas été repris par les étapes de format, qui
 * ne passent qu'une fois : ses réglages le sont au premier chargement où il est actif. Comme à l'étape 1, ce qu'il
 * automatisait passe en auto.
 */
async function takeLateOrigins(): Promise<void> {
  for (const origin of pendingOrigins(takenOver(), isActive)) {
    const world: OldWorld = { active: (id) => id === origin, stored: storedSetting };
    const { rules, choices, sheetOff: off } = settingsTakeover(world);
    if (Object.keys(rules).length) {
      const current = automation();
      await setAutomation({ default: current.default, rules: { ...current.rules, ...rules } });
    }
    for (const [key, value] of Object.entries(choices))
      await setChoice(key as never, value as never);
    if (off) await game.settings!.set(MODULE_ID, SHEET, false);
    await setTakenOver([...takenOver(), origin]);
  }
}

/**
 * Les étapes, par numéro de format : chacune amène le monde au format de son numéro. Une version qui change le format
 * des données, ou qui reprend autre chose d'un module d'origine, ajoute la sienne à la suite.
 */
const STEPS: Record<number, () => Promise<void>> = {
  // Réglages des modules d'origine et drapeaux d'effet de `cosmere-advanced-cards` (#4, #5).
  1: async () => {
    const rules = takeover(oldWorld());
    if (Object.keys(rules).length) {
      const current = automation();
      await setAutomation({ default: current.default, rules: { ...current.rules, ...rules } });
    }
    await convertWorld();
  },
  // Le tour d'un boss où Afflicted agit (#6).
  2: async () => {
    const turns = bossTurns(oldWorld());
    if (turns) await setChoice('afflictedBossTurns', turns);
  },
  // Le repos qui finit Empowered, et le Surprised d'une blessure (#7).
  3: async () => {
    const world = oldWorld();
    if (surprisedAtCombat(world)) await setChoice('injurySurprised', 'combat');
    if (!longRestOnly(world)) return;
    await setChoice('empoweredRest', 'long');
    // L'étape 1 a laissé la règle en manuel, faute de ce choix : en auto, sauf si le MJ a changé le réglage depuis.
    const current = automation();
    const { rules } = current;
    if (untouched(current, takeover(world))) {
      await setAutomation({ ...current, rules: { ...rules, 'empowered.rest': 'auto' } });
    }
  },
  // La prise de posture par l'action d'un talent (#8).
  4: async () => {
    const world = oldWorld();
    const stance = stanceTakeover(world, takeover(world));
    if (stance) await setChoice('stanceOnUse', stance);
  },
  // La vision réduite d'un Disoriented, gardée dans un drapeau du jeton (#6).
  5: convertTokens,
  // La lecture du texte d'un pouvoir (#9).
  6: async () => {
    if (readsText(oldWorld())) await setChoice('catalogText', 'on');
  },
  // Les actions des modules d'origine, le malus d'après s'être relevé, et le catalogue qui ne pose rien seul (#10).
  7: async () => {
    const world = oldWorld();
    if (takeover(world)['action.use'] === 'auto') await setChoice('catalogApply', 'announce');
    await convertActions();
    await convertPenalties();
  },
  // Les greffes sur la fiche (#11).
  8: async () => {
    if (sheetOff(oldWorld())) await game.settings!.set(MODULE_ID, SHEET, false);
  },
  // Les modules d'origine dont les étapes ci-dessus ont repris les réglages : ceux qui sont actifs à ce chargement.
  9: async () => {
    await setTakenOver([...new Set([...takenOver(), ...ORIGINS.filter(isActive)])]);
  },
  // Les copies de « Réinfuser » qui nommaient le lien de spren (#115).
  10: unveilReinfuse,
};

/** Le format des données que ce socle écrit. */
export const FORMAT = Math.max(...Object.keys(STEPS).map(Number));

/** Au `ready` : chez le MJ actif, si le monde n'est pas encore au format courant. */
export async function migrate(): Promise<void> {
  if (!game.users!.activeGM?.isSelf) return;
  try {
    for (let format = formatVersion() + 1; format <= FORMAT; format++) {
      await STEPS[format]?.();
      await setFormatVersion(format);
    }
    await takeLateOrigins();
  } catch (error) {
    // Le format reste en arrière : la reprise sera retentée au prochain chargement. Le MJ doit le savoir : tant
    // qu'elle échoue, les étapes suivantes n'ont pas lieu.
    console.error(`${MODULE_ID} | migration`, error);
    ui.notifications?.error(game.i18n!.localize('CES.Migration.Failed'), { permanent: true });
  }
}
