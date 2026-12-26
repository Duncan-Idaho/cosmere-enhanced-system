// Un clic à la main sur Afflicted, Enhanced, Diminished ou Depleted, dans la fiche ou la palette du jeton, demande la
// valeur, et sa fin en Foundry 14 ; pendant une rencontre, les états qui peuvent durer demandent la leur aussi (réglage
// `askEnd`). Un module d'interface obtient la même fenêtre par `states.manage` ; une macro, un objet ou un module qui ne
// l'appelle pas posent leurs états comme avant. Le clic est arrêté avant le système et Foundry, qui ne savent poser qu'un effet par état.
import { generation, logError, resolve, translate } from '../foundry/environment';
import { statusName } from '../foundry/requirements';
import { combatFor, currentStart, seatsOf } from '../foundry/start';
import { runningCombatant } from '../foundry/turns';
import type { ActorDocument, EffectDocument } from '../foundry/types';
import { write } from '../foundry/write';
import type { ManageStateOptions, StatusId } from '../api/types';
import { isStatusId } from '../states/definitions';
import { isValued } from '../states/values';
import { askEndEnabled, sheetEnabled } from '../settings/settings';
import type { Application } from './index';
import { asksEnd, endOptions } from './end-choice';
import { askState, type EndContext, type Existing, type Input, valueOf } from './value-dialog';

const validFormula = (formula: string): boolean => foundry.dice.Roll.validate(formula);

const existing = (actor: ActorDocument, status: StatusId): Existing[] =>
  [...actor.effects].filter(({ statuses }) => statuses.has(status));

/** Pose l'état saisi ; faux si la valeur est à corriger. */
async function add(
  actor: ActorDocument,
  status: StatusId,
  input: Input,
  overlay: boolean,
  end: EndContext | null,
): Promise<boolean> {
  const value = isValued(status) ? valueOf(status, input) : undefined;
  if (value && 'formula' in value && !validFormula(value.formula)) return false;
  const options = { value, ...(end && endOptions(input, end.running)) };
  const done = await write({ type: 'apply', actor: actor.uuid, status, options });
  if (!done.ok) return done.refused !== 'invalid';
  if (overlay && done.change.after) {
    const effect = resolve(done.change.after.effect) as unknown as EffectDocument | null;
    await effect?.update({ 'flags.core.overlay': true });
  }
  return true;
}

/** Ce que la fenêtre propose pour la fin ; `null` : elle n'en demande pas. */
function endContext(actor: ActorDocument): EndContext | null {
  if (!askEndEnabled()) return null;
  const combat = combatFor(actor);
  const own = combat && seatsOf(combat, actor.uuid)[0];
  if (!combat || !own) return { running: null, combatants: [], chosen: null };
  const running = runningCombatant(combat);
  // Un boss a deux combattants : une seule ligne, ses tours comptent tous.
  const seen = new Map<string, { id: string; name: string }>();
  for (const combatant of combat.combatants) {
    const { id, name, hidden, actor: other } = combatant;
    if (hidden && !game.user!.isGM && other?.uuid !== actor.uuid) continue;
    const key = other?.uuid ?? id;
    if (!seen.has(key)) seen.set(key, { id, name });
  }
  const line = (id: string | null) => {
    const combatant = id ? combat.combatants.get(id) : null;
    return combatant ? (seen.get(combatant.actor?.uuid ?? combatant.id)?.id ?? null) : null;
  };
  return {
    // Le tour d'un combattant caché n'est pas dit au joueur.
    running: line(running) && running,
    combatants: [...seen.values()],
    chosen: line(running) ?? line(own.id),
  };
}

/** Un état sans valeur demande sa fin : le personnage est dans une rencontre et n'a pas encore l'état. */
const asksEndOf = (actor: ActorDocument, status: StatusId): boolean =>
  askEndEnabled() &&
  asksEnd(status) &&
  !existing(actor, status).length &&
  !actor.system.immunities?.condition?.[status] &&
  currentStart(actor).combatant !== null;

/** Une seule fenêtre à la fois par personnage et par état. */
const open = new Set<string>();

/** Le socle prend-il ce geste ? Sinon, qui l'a reçu pose ou retire l'état comme sans lui. */
const takes = (actor: ActorDocument, status: string): status is StatusId =>
  isStatusId(status) &&
  actor.isOwner &&
  sheetEnabled() &&
  (isValued(status) || asksEndOf(actor, status));

async function manage(actor: ActorDocument, status: StatusId, overlay: boolean): Promise<void> {
  const names = { actor: actor.name, condition: statusName(status) };
  if (actor.system.immunities?.condition?.[status] && !existing(actor, status).length) {
    ui.notifications!.warn(translate('GENERIC.Warning.ActorConditionImmune', names));
    return;
  }
  const key = `${actor.uuid} ${status}`;
  if (open.has(key)) return;
  open.add(key);
  try {
    const title = translate('CES.Sheet.Value.Title', names);
    const end = endContext(actor);
    let input: Input = {};
    for (;;) {
      const answer = await askState(title, status, existing(actor, status), input, end);
      if (!answer) return;
      if (answer.action === 'remove') {
        // Parti entre-temps : `write` le refuse, sans rien changer.
        for (const target of answer.effects) {
          await write({ type: 'remove', actor: actor.uuid, target, options: {} });
        }
        return;
      }
      if (await add(actor, status, answer.input, overlay, end)) return;
      input = answer.input;
      ui.notifications!.warn(translate('CES.Sheet.Value.Invalid'));
    }
  } finally {
    open.delete(key);
  }
}

/** `states.manage` : le geste de la fiche, pour un autre module ; faux s'il n'est pas pris. */
export async function manageState(
  actor: ActorDocument,
  status: StatusId,
  { overlay = false }: ManageStateOptions = {},
): Promise<boolean> {
  if (!takes(actor, status)) return false;
  await manage(actor, status, overlay);
  return true;
}

interface Surface {
  /** L'élément cliqué qui désigne un état. */
  control: string;
  status(control: Element): string | null | undefined;
  /** Le clic droit compte aussi. */
  secondary: boolean;
}

const SHEET: Surface = {
  control: '.conditions-set.editable [data-action="cycle-condition"]',
  status: (control) => control.closest('[data-id]')?.getAttribute('data-id'),
  secondary: false,
};

/** Le clic droit de la palette pose l'état en surimpression du jeton : il demande la valeur aussi. */
const HUD: Surface = {
  control: '.status-effects [data-status-id]',
  status: (control) => control.getAttribute('data-status-id'),
  secondary: true,
};

/** Les fenêtres déjà écoutées : leur élément reste d'un rendu à l'autre, pas son contenu. */
const listened = new WeakSet<HTMLElement>();

/** En phase de capture sur la fenêtre : avant le système et Foundry. */
function listen(application: Application, surface: Surface): void {
  const { element } = application;
  if (listened.has(element)) return;
  listened.add(element);
  // L'événement par lequel Foundry reçoit le clic droit.
  const right = generation() < 14 ? 'contextmenu' : 'auxclick';
  const onEvent = (event: MouseEvent) => {
    // `auxclick` est aussi celui du bouton du milieu, que Foundry ignore.
    if (event.type === 'auxclick' && event.button !== 2) return;
    const control = (event.target as Element | null)?.closest?.(surface.control);
    const status = control && surface.status(control);
    // Relus à chaque clic : le réglage, et le personnage (la palette passe d'un jeton à l'autre).
    const { actor } = application;
    if (!status || !actor || !takes(actor, status)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    manage(actor, status, event.type === right).catch((error: unknown) =>
      logError('sheet, states', error),
    );
  };
  element.addEventListener('click', onEvent, { capture: true });
  if (surface.secondary) element.addEventListener(right, onEvent, { capture: true });
}

export const listenSheet = (sheet: Application): void => listen(sheet, SHEET);
export const listenHud = (hud: Application): void => listen(hud, HUD);
