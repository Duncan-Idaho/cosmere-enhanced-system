// Les infusions d'un personnage, dans l'onglet des effets de sa fiche : où elles vivent, leurs points, et de quoi en
// reprendre ou en remettre. Rien ne s'affiche tant qu'il n'a rien infusé.
import type { Infusion, InfusionChange, InfusionResult } from '../api/types';
import { translate } from '../foundry/environment';
import { infusionsApi } from '../foundry/infusions/api';
import { actorAt, effectOf, infusionsBy, investitureOf } from '../foundry/infusions/read';
import type { ActorDocument } from '../foundry/types';
import { button, element, section } from './dom';
import type { Application } from './index';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

interface Dialog {
  wait(config: object): Promise<number | 'cancel' | null | undefined>;
}

/** Combien de points : tout par défaut, et jamais plus. `null` : annulé. */
export async function askPoints(title: string, label: string, max: number): Promise<number | null> {
  const content = element('div', 'ces-infusion-points');
  const amount = element('input');
  amount.type = 'number';
  amount.name = 'points';
  amount.min = '1';
  amount.max = String(max);
  amount.step = '1';
  amount.setAttribute('value', String(max));
  const all = element('input');
  all.type = 'checkbox';
  all.name = 'all';
  all.toggleAttribute('checked', true);
  for (const [name, control] of [
    ['Amount', amount],
    ['All', all],
  ] as const) {
    const group = element('div', 'form-group');
    const title = element('label', '', text(name));
    const fields = element('div', 'form-fields');
    fields.append(control);
    group.append(title, fields);
    content.append(group);
  }
  const answer = await (foundry.applications.api.DialogV2 as unknown as Dialog).wait({
    window: { title },
    position: { width: 320 },
    // La fenêtre reçoit le HTML, pas les éléments.
    content: content.outerHTML,
    buttons: [
      {
        action: 'ok',
        label,
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) =>
          form.querySelector<HTMLInputElement>('[name="points"]')!.valueAsNumber,
      },
      { action: 'cancel', label: text('Cancel'), callback: () => 'cancel' },
    ],
    render: (_: Event, dialog: { element: HTMLElement }) => {
      const points = dialog.element.querySelector<HTMLInputElement>('[name="points"]')!;
      const whole = dialog.element.querySelector<HTMLInputElement>('[name="all"]')!;
      points.addEventListener('input', () => (whole.checked = points.valueAsNumber === max));
      whole.addEventListener('change', () => {
        if (whole.checked) points.valueAsNumber = max;
      });
    },
    rejectClose: false,
  });
  if (typeof answer !== 'number' || !Number.isFinite(answer)) return null;
  return Math.min(Math.max(1, Math.trunc(answer)), max);
}

const REFUSALS = ['noGM', 'noRight', 'notEnough', 'absent', 'settled'];

function report(result: InfusionResult): void {
  // Sans MJ, le socle a déjà prévenu.
  if (result.ok || result.refused === 'noGM') return;
  const key = REFUSALS.includes(result.refused) ? result.refused : 'other';
  ui.notifications!.warn(text(`Refusal.${key}`));
}

const nameOf = (infusion: Infusion) => effectOf(infusion)?.name ?? text('Name');

async function recover(infusion: Infusion): Promise<void> {
  const title = text('RecoverTitle', { name: nameOf(infusion) });
  const points = await askPoints(title, text('Recover'), infusion.points!);
  if (points !== null) report(await infusionsApi.recover(infusion.id, points));
}

async function reinfuse(infusion: Infusion, author: ActorDocument): Promise<void> {
  const { value } = investitureOf(author);
  if (value < 1) return report({ ok: false, refused: 'notEnough' });
  const title = text('ReinfuseTitle', { name: nameOf(infusion) });
  const points = await askPoints(title, text('Reinfuse'), value);
  if (points !== null) report(await infusionsApi.reinfuse(infusion.id, points));
}

function row(infusion: Infusion, author: ActorDocument): HTMLElement {
  const { id, points, parent, location, carrier } = infusion;
  const line = element('li', 'ces-line ces-infusion');
  line.dataset.infusion = id;
  const state = parent
    ? text('Linked')
    : points === null
      ? text('Own')
      : text('Points', { points: String(points) });
  const where = location ?? carrier.name;
  line.append(element('span', '', [nameOf(infusion), where, state].join(' · ')));
  if (parent || !author.isOwner) return line;
  const fail = () => report({ ok: false, refused: 'invalid' });
  if (points === null) {
    // Sur soi : rien à reprendre, mais l'arrêter est toujours possible.
    const end = async () => report(await infusionsApi.end(id));
    line.append(button(text('End'), 'xmark', end, fail));
    return line;
  }
  line.append(
    button(text('Reinfuse'), 'plus', () => reinfuse(infusion, author), fail),
    button(text('Recover'), 'rotate-left', () => recover(infusion), fail),
  );
  return line;
}

export function addInfusions({ actor, element: sheet }: Application): void {
  const tab = sheet.querySelector<HTMLElement>('.tab[data-tab="effects"]');
  if (!actor || !tab) return;
  // Un redessin partiel garde l'onglet : la section d'avant s'en va.
  tab.querySelector('.ces-infusions')?.remove();
  const infusions = infusionsBy(actor);
  if (!infusions.length) return;
  const part = section('ces-infusions', text('Title'));
  const list = element('ul', 'ces-rule');
  list.append(...infusions.map((infusion) => row(infusion, actor)));
  part.append(list);
  tab.append(part);
}

/** Les points vivent ailleurs que sur l'auteur : sa fiche ouverte ne se redessinerait pas seule. */
export function refreshAuthors({ before, after }: InfusionChange): void {
  const uuid = (after ?? before)?.author;
  const author = uuid ? actorAt(uuid) : null;
  if (author?.sheet?.rendered) author.render(false);
}
