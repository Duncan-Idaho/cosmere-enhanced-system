// Un clic à la main sur Afflicted, Enhanced, Diminished ou Depleted, dans la fiche ou la palette du jeton, demande la
// valeur. Les autres états restent un interrupteur, au système et à Foundry : une durée appartient à l'effet qui maintient
// l'état, elle ne se demande pas ici. Un module d'interface obtient la même fenêtre par `states.manage` ; une macro, un
// objet ou un module qui ne l'appelle pas posent leurs états comme avant. Le clic est arrêté avant le système et Foundry,
// qui ne savent poser qu'un effet par état.
import { generation, logError, resolve, translate } from '../foundry/environment';
import { statusName } from '../foundry/requirements';
import type { ActorDocument, EffectDocument } from '../foundry/types';
import { write } from '../foundry/write';
import type { ManageStateOptions, StatusId } from '../api/types';
import { isValued, type ValuedStatusId } from '../states/values';
import { sheetEnabled } from '../settings/settings';
import type { Application } from './index';
import { askValue, type Existing, type Input, valueOf } from './value-dialog';

const validFormula = (formula: string): boolean => foundry.dice.Roll.validate(formula);

const existing = (actor: ActorDocument, status: StatusId): Existing[] =>
  [...actor.effects].filter(({ statuses }) => statuses.has(status));

/** Pose l'état saisi ; faux si la valeur est à corriger. */
async function add(
  actor: ActorDocument,
  status: ValuedStatusId,
  input: Input,
  overlay: boolean,
): Promise<boolean> {
  const value = valueOf(status, input);
  if ('formula' in value && !validFormula(value.formula)) return false;
  const done = await write({ type: 'apply', actor: actor.uuid, status, options: { value } });
  if (!done.ok) return done.refused !== 'invalid';
  if (overlay && done.change.after) {
    const effect = resolve(done.change.after.effect) as unknown as EffectDocument | null;
    await effect?.update({ 'flags.core.overlay': true });
  }
  return true;
}

/** Une seule fenêtre à la fois par personnage et par état. */
const open = new Set<string>();

/** Le socle prend-il ce geste ? Sinon, qui l'a reçu pose ou retire l'état comme sans lui. */
const takes = (actor: ActorDocument, status: string): status is ValuedStatusId =>
  isValued(status) && actor.isOwner && sheetEnabled();

async function manage(
  actor: ActorDocument,
  status: ValuedStatusId,
  overlay: boolean,
): Promise<void> {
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
    let input: Input = {};
    for (;;) {
      const answer = await askValue(title, status, existing(actor, status), input);
      if (!answer) return;
      if (answer.action === 'remove') {
        // Parti entre-temps : `write` le refuse, sans rien changer.
        for (const target of answer.effects) {
          await write({ type: 'remove', actor: actor.uuid, target, options: {} });
        }
        return;
      }
      if (await add(actor, status, answer.input, overlay)) return;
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
