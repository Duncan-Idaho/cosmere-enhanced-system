// Les greffes sur les fiches, la fenêtre d'effet et la palette du jeton du système : voir et saisir ce que le socle définit. Le réglage
// `sheet` les coupe toutes ; une erreur chez elles est journalisée et n'arrête aucune règle.
import type { InfusionChange } from '../api/types';
import { MODULE_ID } from '../constants';
import { hooks, logError } from '../foundry/environment';
import type { ActorDocument, EffectDocument } from '../foundry/types';
import { ruleMode } from '../rules/automation';
import { automation, SHEET, sheetEnabled } from '../settings/settings';
import { markActions } from './actions';
import { addEffectSection, type EffectApplicationWindow } from './effect-section';
import { noteInfusions, wrapEffectsList } from './effects-list';
import { addItemSection, type ItemApplication } from './item-section';
import { addInfusions, refreshAuthorOf, refreshAuthors } from './infusions';
import { addInfusionTab } from './infusion-tab';
import { addNewEffectButton } from './new-effect';
import { observes } from './secrets';
import { addShardbladeButton } from './shardblade';
import { markSpeed, startFromSystemSpeed } from './speed';
import { listenHud, listenSheet } from './valued-states';

/** Une fenêtre de Foundry ; `actor` : celle d'un personnage. */
export interface Application {
  actor?: ActorDocument | null;
  element: HTMLElement;
  isEditable?: boolean;
  render(force?: boolean): unknown;
}

/** Joue une greffe si le réglage le permet ; `always` : même coupé. */
function graft(name: string, task: () => void, always = false): void {
  try {
    if (always || sheetEnabled()) task();
  } catch (error) {
    logError(`sheet, ${name}`, error);
  }
}

/** La vitesse nette est-elle écrite dans la vitesse du système ? */
const speedIsNet = () => ruleMode(automation(), 'speed.net') === 'auto';

/** Les documents dont les fenêtres portent une greffe. */
const GRAFTED = ['Actor', 'Item', 'ActiveEffect'];

/** Le réglage vaut tout de suite : les fiches ouvertes se redessinent. */
function redraw(): void {
  for (const application of foundry.applications.instances.values()) {
    const { actor, document } = application as unknown as {
      actor?: ActorDocument | null;
      document?: { documentName?: string };
    };
    const name = actor?.documentName ?? document?.documentName;
    if (name && GRAFTED.includes(name)) void application.render();
  }
}

export function registerSheet(): void {
  game.settings!.register(MODULE_ID, SHEET, {
    name: 'CES.Sheet.Setting.Name',
    hint: 'CES.Sheet.Setting.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: redraw,
  });
  graft('effects list', wrapEffectsList, true);
  const { on } = hooks();
  on('renderActorSheetV2', (sheet: Application) => {
    graft('states', () => listenSheet(sheet));
    // Même coupé : le bouton d'avant ne doit pas rester.
    graft('new effect', () => addNewEffectButton(sheet, sheetEnabled()), true);
    if (!observes(sheet.actor)) return;
    graft('actions', () => markActions(sheet));
    graft('speed', () => markSpeed(sheet));
    graft('shardblade', () => addShardbladeButton(sheet));
    graft('effects list', () => noteInfusions(sheet));
    graft('infusions', () => addInfusions(sheet));
  });
  on(`${MODULE_ID}.infusionChange`, (change: InfusionChange) =>
    graft('infusions', () => refreshAuthors(change)),
  );
  on('updateActiveEffect', (effect: EffectDocument, changed: object) =>
    graft('infusions', () => refreshAuthorOf(effect, changed)),
  );
  on('renderItemSheetV2', (sheet: ItemApplication) => {
    if (observes(sheet.document as never)) {
      graft('item section', () => addItemSection(sheet));
    }
  });
  on('renderActiveEffectConfig', (app: EffectApplicationWindow) => {
    graft('effect section', () => addEffectSection(app));
    // Même coupé : la fenêtre ne doit pas rester sur un onglet disparu.
    graft('infusion tab', () => addInfusionTab(app, sheetEnabled()), true);
  });
  on('renderTokenHUD', (hud: Application) => graft('states', () => listenHud(hud)));
  on('renderApplicationV2', (application: Application) =>
    // Pas seulement une greffe : quand le socle écrit la vitesse nette, la fenêtre du système l'enregistrerait. Elle
    // en est donc gardée même quand le réglage coupe les greffes.
    graft('speed dialog', () => startFromSystemSpeed(application), speedIsNet()),
  );
}
