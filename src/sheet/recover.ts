// La fenêtre de reprise : combien de points l'auteur reprend dans ses infusions, avec la distance de chacune. Elle s'ouvre à
// l'usage d'une action qui le dit (`recovers`, docs/api.md, § 11), ou par le bouton de la fiche.
import type { ActionRule, Infusion } from '../api/types';
import { MODULE_ID } from '../constants';
import { catalogApi } from '../foundry/catalog';
import { hooks, logError, resolve, translate } from '../foundry/environment';
import { infusionsApi } from '../foundry/infusions/api';
import { effectOf, infusionsBy, investitureOf } from '../foundry/infusions/read';
import { distanceBetween, reachOf, tokenOf } from '../foundry/positions';
import { holder } from '../foundry/read';
import type { ActorDocument, ItemDocument } from '../foundry/types';
import { rangeOf, room } from '../infusions/data';
import { element } from './dom';
import { report } from './infusion-report';

const BLOCK = 'recoverInReach';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.recoverInReach': boolean;
  }
}

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

const recovers = (item: ItemDocument) =>
  (catalogApi.find(item as never) as ActionRule | null)?.recovers === true;

/** Où est l'infusion, en pieds de l'auteur ; `null` : un lieu, ou un jeton absent de la scène. */
function distanceTo(author: ActorDocument, { carrier, target }: Infusion): number | null {
  if (target === 'location') return null;
  const found = resolve(carrier.uuid) as unknown as ActorDocument | ItemDocument | null;
  const bearer = found?.documentName === 'Item' ? holder(found) : found;
  if (!bearer) return null;
  // Sur lui, ou dans son inventaire.
  if (bearer.uuid === author.uuid) return 0;
  const [from, to] = [tokenOf(author.uuid), tokenOf(bearer.uuid)];
  const distance = from && to ? distanceBetween(from, to) : Infinity;
  return Number.isFinite(distance) ? distance : null;
}

interface Row {
  infusion: Infusion;
  /** Le plus que l'auteur peut en reprendre. */
  most: number;
  label: string;
  blocked: boolean;
}

function rowOf(infusion: Infusion, author: ActorDocument, item: ItemDocument | null): Row {
  const distance = distanceTo(author, infusion);
  const range = rangeOf(distance, reachOf(author, item));
  const where = text(`Range.${range}`, { distance: String(distance ?? '') });
  const { value, max } = investitureOf(author);
  return {
    infusion,
    most: Math.min(infusion.points!, room(value, max)),
    label: `${effectOf(infusion)?.name ?? text('Name')} (${where})`,
    blocked: range === 'out' && game.settings!.get(MODULE_ID, BLOCK),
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

/** Ouvre la fenêtre pour ces infusions, puis reprend ce qui est demandé. `item` : l'action, dont l'allonge compte. */
export async function recoverWindow(
  author: ActorDocument,
  infusions: Infusion[],
  item: ItemDocument | null,
): Promise<void> {
  const { value, max } = investitureOf(author);
  const left = room(value, max);
  if (left < 1) return report({ ok: false, refused: 'full' });
  const rows = infusions.map((infusion) => rowOf(infusion, author, item));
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

/** L'action de reprise du personnage, pour lire son allonge depuis la fiche. */
export const recoveryAction = (actor: ActorDocument): ItemDocument | null =>
  [...actor.items].find((item) => item.type === 'action' && recovers(item)) ?? null;

export function registerRecover(): void {
  game.settings!.register(MODULE_ID, BLOCK, {
    name: 'CES.Infusions.InReach.Name',
    hint: 'CES.Infusions.InReach.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  });
  hooks().on('cosmere-rpg.useItem', (item: ItemDocument & { actor?: ActorDocument | null }) => {
    const { actor } = item;
    if (!actor || !recovers(item)) return;
    const infusions = infusionsBy(actor).filter(({ points }) => points !== null);
    // Rien d'infusé : l'usage reste ce qu'il est dans le système.
    if (!infusions.length) return;
    recoverWindow(actor, infusions, item).catch((error: unknown) =>
      logError('recover window', error),
    );
  });
}
