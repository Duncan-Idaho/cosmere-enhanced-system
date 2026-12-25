// La vitesse sur la fiche : marquée comme un attribut modifié quand un état ou un effet la change, avec la raison ; et la
// fenêtre « vitesse » du système, qui part de la vitesse d'avant les états au lieu d'enregistrer la vitesse réduite.
import type { MovementMode } from '../api/types';
import { MODES } from '../data/compute';
import { translate } from '../foundry/environment';
import { actorData } from '../foundry/prepare';
import { changesOf } from '../foundry/read';
import type { ActorDocument } from '../foundry/types';
import type { Application } from './index';
import { detached, enteredRate, plainSpeed, type PreparedRate } from './rate';

type Movement = Partial<Record<MovementMode, { rate: PreparedRate }>>;

interface Speed {
  mode: MovementMode;
  rate: PreparedRate;
  entered: ReturnType<typeof enteredRate>;
  /** Sans les états ni les effets. */
  plain: number;
}

function speedsOf(actor: ActorDocument): Speed[] {
  const { speed } = actorData(actor);
  const source = (actor as unknown as { _source: { system: { movement?: Movement } } })._source;
  return MODES.flatMap((mode) => {
    const rate = actor.system.movement?.[mode]?.rate;
    if (!rate) return [];
    const stored = source.system.movement?.[mode]?.rate;
    const entered = enteredRate(rate, stored, speed[mode].system);
    return [{ mode, rate, entered, plain: plainSpeed(rate, entered) }];
  });
}

/** Ce qui change cette vitesse, en clair : les états quand la vitesse nette est écrite, et les effets sur le bonus. */
function reasons(actor: ActorDocument, { mode, rate }: Speed): string[] {
  const { system, modifiers } = actorData(actor).speed[mode];
  const effects = [...actor.allApplicableEffects()]
    .filter(({ active }) => active)
    .flatMap((effect) =>
      changesOf(effect)
        .filter(({ key }) => key === `system.movement.${mode}.rate.bonus`)
        .map(({ value }) => {
          const amount = Number(value);
          const text = amount > 0 ? `+${amount}` : String(value).replace('-', '−');
          return translate('CES.Source.Explained', { source: effect.name, text });
        }),
    );
  return [...effects, ...(rate.value !== system ? modifiers.map(({ label }) => label) : [])];
}

const highest = (speeds: Speed[], value: (speed: Speed) => number) =>
  speeds.reduce<Speed | undefined>(
    (best, speed) => (value(speed) > (best ? value(best) : 0) ? speed : best),
    undefined,
  );

export function markSpeed({ actor, element }: Application): void {
  const container = element.querySelector<HTMLElement>('.derived-stat.movement .container');
  const value = container?.querySelector<HTMLElement>('.value');
  if (!actor || !container || !value || container.classList.contains('ces-modified')) return;
  const speeds = speedsOf(actor);
  // Le mode que la fiche montre : le plus rapide. Tous à 0, elle ne montre rien.
  const shown = highest(speeds, ({ rate }) => rate.value) ?? highest(speeds, ({ plain }) => plain);
  if (!shown || shown.rate.value === shown.plain) return;
  if (!value.textContent.trim()) value.textContent = String(shown.rate.value);
  container.classList.add('ces-modified');
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-bolt ces-modified-icon';
  (container.querySelector('.unit') ?? container).append(icon);
  const lines = [
    ...reasons(actor, shown),
    translate('CES.Sheet.PlainSpeed', { value: String(shown.plain) }),
  ].map((line) => `<div>${foundry.utils.escapeHTML(line)}</div>`);
  container.dataset.tooltip = (container.dataset.tooltip ?? '') + lines.join('');
}

/** La fenêtre du système : elle travaille sur la donnée préparée du personnage, qu'elle enregistre en entier. */
interface SpeedDialog extends Application {
  movementData?: Movement;
}

const corrected = new WeakSet<object>();

export function startFromSystemSpeed(application: Application): void {
  const dialog = application as SpeedDialog;
  if (!dialog.element?.classList.contains('configure-movement-rate')) return;
  if (!dialog.movementData || !dialog.actor || corrected.has(dialog)) return;
  corrected.add(dialog);
  const speeds = speedsOf(dialog.actor);
  if (speeds.every(({ rate, plain }) => rate.value === plain)) return;
  dialog.movementData = {
    ...dialog.movementData,
    ...Object.fromEntries(
      speeds.map(({ mode, rate, entered }) => [mode, { rate: detached(rate, entered) }]),
    ),
  };
  dialog.render(true);
}
