// La migration depuis les modules d'origine : faite une fois par le MJ actif. SEUL fichier du socle qui lit les données
// d'un autre module : leurs réglages, repris dans `automation`, et leurs drapeaux d'effet.
import type { AutomationSetting, RuleId } from './api/types';
import { MODULE_ID } from './constants';
import { generation } from './foundry/environment';
import { VISION_FLAG } from './foundry/vision';
import type { StanceOnUse } from './rules/stance-use';
import type { ActorDocument, EffectDocument, TokenDocument } from './foundry/types';
import { type ChoiceValue, isChoice, setChoice } from './settings/choices';
import { automation, formatVersion, setAutomation, setFormatVersion } from './settings/settings';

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

const oldWorld = (): OldWorld => ({
  active: (id) => game.modules!.get(id)?.active === true,
  stored: storedSetting,
});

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
  } catch (error) {
    // Le format reste en arrière : la reprise sera retentée au prochain chargement.
    console.error(`${MODULE_ID} | migration`, error);
  }
}
