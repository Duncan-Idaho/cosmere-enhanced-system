// Les greffes sur la fiche et la palette du jeton du système : voir et saisir ce que le socle définit. Le réglage
// `sheet` les coupe toutes ; une erreur chez elles est journalisée et n'arrête aucune règle.
import { MODULE_ID } from '../constants';
import { hooks, logError } from '../foundry/environment';
import type { ActorDocument } from '../foundry/types';
import { SHEET, sheetEnabled } from '../settings/settings';
import { markActions } from './actions';
import { addShardbladeButton } from './shardblade';
import { markSpeed, startFromSystemSpeed } from './speed';
import { listenHud, listenSheet } from './valued-states';

/** Une fenêtre de Foundry ; `actor` : celle d'un personnage. */
export interface Application {
  actor?: ActorDocument | null;
  element: HTMLElement;
  render(force?: boolean): unknown;
}

/** Joue une greffe si le réglage le permet. */
function graft(name: string, task: () => void): void {
  try {
    if (sheetEnabled()) task();
  } catch (error) {
    logError(`sheet, ${name}`, error);
  }
}

/** Le réglage vaut tout de suite : les fiches ouvertes se redessinent. */
function redraw(): void {
  for (const application of foundry.applications.instances.values()) {
    const { actor } = application as unknown as Application;
    if (actor?.documentName === 'Actor') void application.render();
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
  const { on } = hooks();
  on('renderActorSheetV2', (sheet: Application) => {
    graft('states', () => listenSheet(sheet));
    graft('actions', () => markActions(sheet));
    graft('speed', () => markSpeed(sheet));
    graft('shardblade', () => addShardbladeButton(sheet));
  });
  on('renderTokenHUD', (hud: Application) => graft('states', () => listenHud(hud)));
  on('renderApplicationV2', (application: Application) =>
    graft('speed dialog', () => startFromSystemSpeed(application)),
  );
}
