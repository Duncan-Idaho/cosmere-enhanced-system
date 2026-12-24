// La migration depuis les modules d'origine : faite une fois par le MJ actif. SEUL fichier du socle qui lit les données
// d'un autre module. Pour l'instant : leurs réglages, repris dans `automation`.
import type { AutomationSetting, RuleId } from './api/types';
import { MODULE_ID } from './constants';
import { automation, formatVersion, setAutomation, setFormatVersion } from './settings/settings';

/** Le format des données que ce socle écrit : une version qui le change ajoute une étape à `migrate`. */
export const FORMAT = 1;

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

  // `long` (au repos long seulement) ne se dit pas par un mode : laissé en manuel. `short` et `both` valaient `rest`.
  const empowered = read(SPHERES, 'restEmpowered', 'rest');
  auto(empowered !== undefined && empowered !== 'never' && empowered !== 'long', 'empowered.rest');

  return rules;
}

/** Les réglages d'un module qui ne les déclare plus ne se lisent que dans le stockage du monde. */
function storedSetting(key: string): unknown {
  const storage = game.settings!.storage.get('world') as unknown as {
    getSetting(key: string): { value: unknown } | undefined;
  };
  return storage.getSetting(key)?.value;
}

/** Au `ready` : chez le MJ actif, si le monde n'est pas encore au format courant. */
export async function migrate(): Promise<void> {
  if (!game.users!.activeGM?.isSelf || formatVersion() >= FORMAT) return;
  try {
    const rules = takeover({
      active: (id) => game.modules!.get(id)?.active === true,
      stored: storedSetting,
    });
    if (Object.keys(rules).length) {
      const current = automation();
      await setAutomation({ default: current.default, rules: { ...current.rules, ...rules } });
    }
    await setFormatVersion(FORMAT);
  } catch (error) {
    // Le format reste en arrière : la reprise sera retentée au prochain chargement.
    console.error(`${MODULE_ID} | migration`, error);
  }
}
