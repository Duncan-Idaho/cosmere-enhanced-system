// La fenêtre de reprise : combien de points l'auteur reprend dans ses infusions, avec la distance de chacune. Elle s'ouvre à
// l'usage d'une action qui le dit (`recovers`, docs/api.md, § 11), ou par le bouton de la fiche.
import type { ActionRule, Infusion } from '../api/types';
import { catalogApi } from '../foundry/catalog';
import { config, hooks, logError, translate } from '../foundry/environment';
import { infusionsApi } from '../foundry/infusions/api';
import { closest, rangeTo } from '../foundry/infusions/range';
import { infusionsBy, investitureOf, pointsOf } from '../foundry/infusions/read';
import { placedName } from '../foundry/infusions/reinfuse';
import { report } from '../foundry/infusions/report';
import type { ActorDocument, ItemDocument } from '../foundry/types';
import { room } from '../infusions/data';
import { afterNonActionUse, type User } from './after-use';
import { element } from './dom';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

const recovers = (item: ItemDocument) =>
  (catalogApi.find(item as never) as ActionRule | null)?.recovers === true;

interface Row {
  infusion: Infusion;
  /** Le plus que l'auteur peut en reprendre. */
  most: number;
  label: string;
  blocked: boolean;
}

function rowOf(infusion: Infusion, author: ActorDocument): Row {
  const { label, blocked } = rangeTo(author, infusion, 'recover');
  const { value, max } = investitureOf(author);
  return {
    infusion,
    most: Math.min(pointsOf(infusion) ?? 0, room(value, max)),
    label: `${placedName(infusion)} (${label})`,
    blocked,
  };
}

/** Le HTML : la fenêtre reçoit un texte, pas des éléments. Une seule infusion : tout, par défaut ; plusieurs : à choisir. */
function contentOf(rows: Row[], left: number): string {
  const content = element('div', 'ces-infusion-points');
  if (Number.isFinite(left)) {
    content.append(element('p', '', text('Room', { points: String(left) })));
  }
  const alone = rows.length === 1;
  for (const { infusion, most, label, blocked } of rows) {
    const group = element('div', 'form-group');
    group.dataset.infusion = infusion.id;
    const points = element('input');
    points.type = 'number';
    points.name = 'points';
    points.min = '0';
    points.max = String(most);
    points.step = '1';
    points.setAttribute('value', String(alone && !blocked ? most : 0));
    points.setAttribute('aria-label', label);
    const all = element('input');
    all.type = 'checkbox';
    all.name = 'all';
    all.toggleAttribute('checked', alone && !blocked);
    points.disabled = all.disabled = blocked;
    const whole = element('label', '', text('All'));
    whole.prepend(all);
    const fields = element('div', 'form-fields');
    fields.append(points, whole);
    group.append(element('label', '', label), fields);
    if (blocked) group.append(element('p', 'hint', text('Blocked')));
    content.append(group);
  }
  return content.outerHTML;
}

type Taken = [id: string, points: number][];

interface Dialog {
  wait(config: object): Promise<Taken | string | null | undefined>;
}

function readTaken(form: HTMLElement, rows: Row[]): Taken {
  return rows.flatMap(({ infusion, most, blocked }) => {
    const group = form.querySelector(`[data-infusion="${infusion.id}"]`);
    const value = group?.querySelector<HTMLInputElement>('[name="points"]')?.valueAsNumber || 0;
    const points = Math.min(Math.max(0, Math.trunc(value)), most);
    return points && !blocked ? [[infusion.id, points] as Taken[number]] : [];
  });
}

/** Ouvre la fenêtre pour ces infusions, puis reprend ce qui est demandé. */
export async function recoverWindow(author: ActorDocument, infusions: Infusion[]): Promise<void> {
  const { value, max } = investitureOf(author);
  const left = room(value, max);
  if (left < 1) return report({ ok: false, refused: 'full' });
  const rows = infusions.map((infusion) => rowOf(infusion, author));
  const answer = await (foundry.applications.api.DialogV2 as unknown as Dialog).wait({
    window: { title: text('RecoverTitle', { name: author.name }) },
    classes: ['ces-recover'],
    position: { width: 460 },
    content: contentOf(rows, left),
    buttons: [
      {
        action: 'ok',
        label: text('Recover'),
        default: true,
        disabled: rows.every(({ blocked }) => blocked),
        callback: (_: Event, { form }: { form: HTMLFormElement }) => readTaken(form, rows),
      },
      { action: 'cancel', label: text('Cancel'), callback: () => 'cancel' },
    ],
    render: (_: Event, dialog: { element: HTMLElement }) => {
      for (const group of dialog.element.querySelectorAll('[data-infusion]')) {
        const points = group.querySelector<HTMLInputElement>('[name="points"]')!;
        const all = group.querySelector<HTMLInputElement>('[name="all"]')!;
        const most = Number(points.max);
        points.addEventListener('input', () => (all.checked = points.valueAsNumber === most));
        all.addEventListener('change', () => (points.valueAsNumber = all.checked ? most : 0));
      }
    },
    rejectClose: false,
  });
  if (!Array.isArray(answer)) return;
  // L'une après l'autre : la place qui reste se relit à chaque reprise.
  for (const [id, points] of answer) {
    const result = await infusionsApi.recover(id, points);
    if (!result.ok) return report(result);
  }
}

/** L'usage d'une action ou d'un talent `recovers` par ce personnage. */
function used(actor: ActorDocument, item: ItemDocument): void {
  if (!recovers(item)) return;
  const infusions = infusionsBy(actor)
    .filter(({ points }) => points !== null)
    .map((each) => closest(actor, each, 'recover'));
  // Rien d'infusé : l'usage reste ce qu'il est dans le système.
  if (!infusions.length) return;
  recoverWindow(actor, infusions).catch((error: unknown) => logError('recover window', error));
}

export function registerRecover(): void {
  hooks().on('cosmere-rpg.useItem', (item: ItemDocument & { actor?: ActorDocument | null }) => {
    if (item.actor) used(item.actor, item);
  });
  afterNonActionUse(config().Actor.documentClass.prototype as unknown as User, used);
}
