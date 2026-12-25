// Les greffes sur la fiche et la palette du jeton du système : voir et saisir ce que le socle définit. Le réglage
// `sheet` les coupe toutes ; une erreur chez elles est journalisée et n'arrête aucune règle.
import { MODULE_ID } from '../constants';
import { generation, hooks, logError } from '../foundry/environment';
import type { ActorDocument } from '../foundry/types';
import { ruleMode } from '../rules/automation';
import { ASK_END, automation, SHEET, sheetEnabled } from '../settings/settings';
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

/** Ce que la fiche du système (3.2) cache à qui n'a qu'un droit limité ne se dit pas non plus ici. */
const observes = ({ actor }: Application): boolean =>
  !!(
    actor as unknown as { testUserPermission?(user: unknown, level: string): boolean } | null
  )?.testUserPermission?.(game.user, 'OBSERVER');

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
  game.settings!.register(MODULE_ID, ASK_END, {
    name: 'CES.Sheet.AskEnd.Name',
    hint: 'CES.Sheet.AskEnd.Hint',
    scope: 'world',
    config: generation() >= 14,
    type: Boolean,
    default: true,
  });
  const { on } = hooks();
  on('renderActorSheetV2', (sheet: Application) => {
    graft('states', () => listenSheet(sheet));
    if (!observes(sheet)) return;
    graft('actions', () => markActions(sheet));
    graft('speed', () => markSpeed(sheet));
    graft('shardblade', () => addShardbladeButton(sheet));
  });
  on('renderTokenHUD', (hud: Application) => graft('states', () => listenHud(hud)));
  on('renderApplicationV2', (application: Application) =>
    // Pas seulement une greffe : quand le socle écrit la vitesse nette, la fenêtre du système l'enregistrerait. Elle
    // en est donc gardée même quand le réglage coupe les greffes.
    graft('speed dialog', () => startFromSystemSpeed(application), speedIsNet()),
  );
}
