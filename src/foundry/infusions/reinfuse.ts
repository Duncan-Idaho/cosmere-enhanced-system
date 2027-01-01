// Réinfuser est une action du personnage (« Réinfuser », dans le pack du socle), que le suivi de combat compte. La fenêtre
// de l'action, celle du début du tour et le bouton de la fiche passent tous par elle : une seule infusion extérieure à la
// fois, et un seul usage gratuit pour toutes les illusions.
import type { Infusion, InfusionResult, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { allot, asList, ending, type Origin, preselect } from '../../infusions/choice';
import { isIllusion, reinfuseCost } from '../../infusions/terms';
import { packActions, REINFUSE } from '../actions';
import { ruleFor } from '../catalog';
import { hooks, logError, translate } from '../environment';
import { maintainedName, maintainNow } from '../maintain';
import type { ActorDocument, ItemDocument } from '../types';
import { infusionsApi } from './api';
import { closest, rangeTo } from './range';
import { effectOf, infusionsBy, investitureOf, pointsOf } from './read';
import { report } from './report';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.${key}`, data);

export const nameOf = (infusion: Infusion): string => effectOf(infusion)?.name ?? text('Name');

/** Avec son lieu ou son porteur : deux infusions de la même action ont le même nom. */
export const placedName = (infusion: Infusion): string =>
  `${nameOf(infusion)} · ${infusion.location ?? infusion.carrier.name}`;

// ---------------------------------------------------------------------------------------------------------------------
// L'action
// ---------------------------------------------------------------------------------------------------------------------

/** Ce que cet usage porte dans ses options : l'infusion est déjà choisie, et l'usage dit s'il a eu lieu. */
interface Mark {
  used: boolean;
}
type UseOptions = { actor?: ActorDocument | null } & Record<string, Mark | undefined>;

type Usable = ItemDocument & { clone(changes: object, context: object): ItemDocument };
type User = ActorDocument & { useItem(item: ItemDocument, options: object): Promise<unknown> };

/** Celle de sa fiche, sinon celle du pack, sans rien y ajouter ; au coût de cette infusion. */
async function actionFor(author: ActorDocument, surge: string): Promise<ItemDocument> {
  const activation = { cost: reinfuseCost(surge) };
  const isAction = ({ system }: ItemDocument) => system.id === REINFUSE;
  const own = [...author.items].find(isAction) as Usable | undefined;
  if (own) return own.clone({ system: { activation } }, { keepId: true });
  const found = (await packActions()).find(isAction) as unknown as Usable;
  const value = translate('CES.Pack.reinfuse.Description');
  const description = { value, chat: value, short: value };
  return found.clone(
    { name: translate('CES.Pack.reinfuse.Name'), system: { activation, description } },
    { keepId: true },
  );
}

/**
 * `null` : l'usage a été refusé, par le système ou par un module, qui l'a déjà dit. `used` : l'action a déjà servi, les
 * illusions se réinfusent toutes par un seul usage.
 */
async function reinfuseOne(
  author: ActorDocument,
  infusion: Infusion,
  points: number,
  reason?: Reason,
  used = false,
): Promise<InfusionResult | null> {
  // Avant l'usage : une action refusée ici ne se compte pas.
  if (investitureOf(author).value < points) return { ok: false, refused: 'notEnough' };
  const mark: Mark = { used };
  if (!used) {
    const action = await actionFor(author, infusion.surge);
    await (author as User).useItem(action, { [MODULE_ID]: mark });
  }
  return mark.used ? infusionsApi.reinfuse(infusion.id, points, { reason }) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// La fenêtre
// ---------------------------------------------------------------------------------------------------------------------

type Added = [infusion: Infusion, points: number];

/** Ce que le joueur décide : les infusions sur soi qu'il arrête, une infusion à prolonger, les illusions. */
interface Choice {
  /** Les actions dont il maintient l'effet. */
  maintained: ItemDocument[];
  ended: Infusion[];
  one: Added | null;
  illusions: Added[];
  left: number;
}

interface Dialog {
  close(): Promise<unknown>;
  element: HTMLElement;
}

interface Asked {
  /** Les infusions sur soi à payer maintenant. */
  own?: Infusion[];
  external: Infusion[];
  /** Les actions dont l'effet finit ce tour-ci, sauf maintenu. */
  maintained?: ItemDocument[];
  hint: string;
  /** Ce qui est choisi d'emblée en dépend. */
  origin: Origin;
  opened?(dialog: Dialog): void;
}

/** Une infusion extérieure de la fenêtre, avec ce qu'on en dit. */
interface Listed {
  infusion: Infusion;
  points: number;
  label: string;
  blocked: boolean;
}

function node(
  tag: string,
  content = '',
  className = '',
  attributes: Record<string, string> = {},
): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = content;
  made.className = className;
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
  return made;
}

function field(label: string, name: string, attributes: Record<string, string>, off = false) {
  const group = node('div', '', 'form-group');
  const input = node('input', '', '', { ...attributes, name, 'aria-label': label });
  input.toggleAttribute('disabled', off);
  group.append(node('label', label), input);
  return group;
}

const number = (max: number, value: number): Record<string, string> => ({
  type: 'number',
  min: '0',
  max: String(max),
  step: '1',
  value: String(value),
});

/** « finira », en jaune : montré pendant la saisie, au début du tour. */
function mark(id: string): HTMLElement {
  return node('span', text('Offer.Ends'), 'ces-ends', { 'data-ends': id, hidden: '' });
}

/** ▶ ou ▷ du système, et ce qu'il dit à un lecteur d'écran. */
function cost(type: 'act' | 'fre'): HTMLElement[] {
  return [
    node('span', type === 'act' ? '▶' : '▷', 'ces-cost', { 'aria-hidden': 'true' }),
    node('span', ` ${text(`Offer.Cost.${type}`)} : `, 'ces-sr'),
  ];
}

function part(title: Node[], rows: HTMLElement[]): HTMLElement[] {
  if (!rows.length) return [];
  const box = node('fieldset');
  const legend = node('legend');
  legend.append(...title);
  box.append(legend, ...rows);
  return [box];
}

const hint = (key: string) => node('p', text(key), 'hint');

function radio({ label, blocked, infusion }: Listed, picked: string) {
  const row = node('label', '', 'ces-choice');
  const input = node('input', '', '', { type: 'radio', name: 'pick', value: infusion.id });
  input.toggleAttribute('checked', picked === infusion.id);
  input.toggleAttribute('disabled', blocked);
  row.append(input, ...cost('act'), node('span', label), mark(infusion.id));
  return row;
}

function noneRadio(picked: string) {
  const row = node('label', '', 'ces-choice');
  const input = node('input', '', '', { type: 'radio', name: 'pick', value: '' });
  input.toggleAttribute('checked', !picked);
  row.append(input, node('span', text('Offer.None')));
  return row;
}

function list(listed: Listed[], picked: string) {
  const select = node('select', '', 'ces-choice', {
    name: 'pick',
    'aria-label': text('Offer.External'),
  });
  select.append(node('option', text('Offer.None'), '', { value: '' }));
  for (const { infusion, label, blocked } of listed) {
    const option = node('option', `▶ ${label}`, '', {
      value: infusion.id,
      'aria-label': `${text('Offer.Cost.act')} : ${label}`,
      'data-label': label,
    });
    option.toggleAttribute('selected', picked === infusion.id);
    option.toggleAttribute('disabled', blocked);
    select.append(option);
  }
  return select;
}

/** Le HTML : la fenêtre reçoit un texte, pas des éléments. */
function contentOf(
  author: ActorDocument,
  { own = [], external, maintained = [], hint: said, origin }: Asked,
): string {
  const { value } = investitureOf(author);
  const listed = external.map((infusion) => {
    const range = rangeTo(author, infusion, 'reinfuse');
    const label = text('Offer.Choice', {
      infusion: placedName(infusion),
      points: String(pointsOf(infusion)),
      distance: range.label,
    });
    return { infusion, points: pointsOf(infusion)!, label, blocked: range.blocked };
  });
  const ones = listed.filter(({ infusion }) => !isIllusion(infusion.surge));
  const illusions = listed.filter(({ infusion }) => isIllusion(infusion.surge));
  const chosen = preselect(
    listed.map(({ infusion, blocked }) => ({
      id: infusion.id,
      illusion: isIllusion(infusion.surge),
      blocked,
    })),
    origin,
  );
  const picked = chosen.pick;
  const outOfReach = (rows: Listed[]) =>
    rows.some(({ blocked }) => blocked) ? [hint('Blocked')] : [];

  // Dans une liste, la marque d'une ligne fermée ne se voit pas : elles sont redites dessous.
  const choices = asList(ones.length)
    ? [list(ones, picked), node('p', '', 'ces-ends ces-ending', { hidden: '' })]
    : [noneRadio(picked), ...ones.map((each) => radio(each, picked))];
  const points = field(text('Offer.Points'), 'points', { ...number(value, 1), min: '1' }, !picked);

  const content = node('div');
  content.append(
    node('p', said),
    ...(own.length + external.length ? [node('p', '', 'ces-left')] : []),
    ...part(
      [node('span', text('Offer.Maintained'))],
      maintained.map((item) => {
        const label = text('Offer.Maintain', { effect: maintainedName(author, item) });
        const row = field(label, `maintain.${item.uuid}`, { type: 'checkbox' });
        const type = ruleFor(item, author)?.maintain?.cost?.type;
        if (type === 'act' || type === 'fre') row.querySelector('label')!.prepend(...cost(type));
        row.append(mark(item.uuid));
        return row;
      }),
    ),
    ...part(
      [node('span', text('Offer.Own'))],
      own.map((infusion) => {
        const row = field(
          text('Offer.Keep', { infusion: nameOf(infusion) }),
          `keep.${infusion.id}`,
          { type: 'checkbox', checked: '' },
        );
        row.append(mark(infusion.id));
        return row;
      }),
    ),
    ...part(
      [node('span', text('Offer.External'))],
      ones.length ? [...choices, points, ...outOfReach(ones)] : [],
    ),
    ...part(
      [...cost('fre'), node('span', text('Offer.Illusions'))],
      illusions.length
        ? [
            ...illusions.map(({ infusion, label, blocked }) => {
              const row = field(
                label,
                `add.${infusion.id}`,
                number(value, chosen.illusion === infusion.id ? 1 : 0),
                blocked,
              );
              row.append(mark(infusion.id));
              return row;
            }),
            ...outOfReach(illusions),
          ]
        : [],
    ),
  );
  return content.innerHTML;
}

/** L'infusion choisie, en bouton radio ou dans la liste. */
const pickedIn = (form: HTMLElement): string =>
  (
    form.querySelector<HTMLInputElement>('input[name="pick"]:checked') ??
    form.querySelector<HTMLSelectElement>('select[name="pick"]')
  )?.value ?? '';

/** Ce qui est coché se paie d'abord ; jamais plus que l'investiture, toutes infusions réunies. */
function readChoice(
  form: HTMLElement,
  { own = [], external, maintained: kept = [] }: Asked,
  value: number,
): Choice {
  const input = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  const maintained = kept.filter(({ uuid }) => input(`maintain.${uuid}`)?.checked);
  const ended = own.filter(({ id }) => input(`keep.${id}`)?.checked === false);
  const wanted = (field: HTMLInputElement | null) =>
    field && !field.disabled ? field.valueAsNumber : 0;
  const picked = external.find(({ id }) => id === pickedIn(form));
  const illusions = external.filter(({ surge }) => isIllusion(surge));
  const { points, left } = allot(
    [
      picked ? wanted(input('points')) : 0,
      ...illusions.map(({ id }) => wanted(input(`add.${id}`))),
    ],
    value,
    own.length - ended.length,
  );
  return {
    maintained,
    ended,
    one: picked && points[0] ? [picked, points[0]] : null,
    illusions: illusions.flatMap((each, index): Added[] =>
      points[index + 1] ? [[each, points[index + 1]!]] : [],
    ),
    left,
  };
}

/** Marque ce qui finirait à la validation ; au début du tour seulement, ailleurs valider ne finit rien. */
function showEnding(form: HTMLElement, asked: Asked, value: number): void {
  const { own = [], external, maintained = [] } = asked;
  const { one, illusions, maintained: kept } = readChoice(form, asked, value);
  const added = new Map([...(one ? [one] : []), ...illusions].map(([each, n]) => [each.id, n]));
  const ids = new Set(
    ending(
      own.map(({ id }) => ({
        id,
        kept: form.querySelector<HTMLInputElement>(`input[name="keep.${id}"]`)?.checked !== false,
      })),
      external.map((each) => ({
        id: each.id,
        points: pointsOf(each)!,
        added: added.get(each.id) ?? 0,
      })),
      value,
    ),
  );
  for (const item of maintained) if (!kept.includes(item)) ids.add(item.uuid);
  for (const each of form.querySelectorAll<HTMLElement>('[data-ends]')) {
    each.hidden = !ids.has(each.dataset.ends!);
  }
  const options = [...form.querySelectorAll<HTMLOptionElement>('option[data-label]')];
  for (const option of options) {
    const ends = ids.has(option.value) ? ` · ${text('Offer.Ends')}` : '';
    option.textContent = `▶ ${option.dataset.label}${ends}`;
    option.classList.toggle('ces-ends', !!ends);
    option.setAttribute('aria-label', `${text('Offer.Cost.act')} : ${option.dataset.label}${ends}`);
  }
  const summary = form.querySelector<HTMLElement>('.ces-ending');
  if (summary) {
    const names = external
      .filter(({ id, surge }) => !isIllusion(surge) && ids.has(id))
      .map(placedName);
    summary.hidden = !names.length;
    summary.textContent = text('Offer.Ending', { infusions: names.join(', ') });
  }
}

async function ask(author: ActorDocument, asked: Asked): Promise<Choice | null> {
  const { value } = investitureOf(author);
  const { DialogV2 } = foundry.applications.api as unknown as {
    DialogV2: { wait(config: object): Promise<Choice | string | null | undefined> };
  };
  const answer = await DialogV2.wait({
    window: {
      title: text(
        (asked.own?.length ?? 0) + asked.external.length ? 'Offer.Title' : 'Offer.MaintainTitle',
        {
          name: author.name,
        },
      ),
    },
    classes: ['ces-reinfuse'],
    position: { width: 460 },
    content: contentOf(author, asked),
    buttons: [
      {
        action: 'ok',
        label: text('Offer.Confirm'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => readChoice(form, asked, value),
      },
      // Comme la croix et Échap : rien n'est décidé (issue #106).
      ...(asked.origin.from === 'turn' ? [{ action: 'later', label: text('Offer.Later') }] : []),
    ],
    render: (_: Event, dialog: Dialog) => {
      const tell = () => {
        // « Aucune » : rien à saisir.
        const points = dialog.element.querySelector<HTMLInputElement>('input[name="points"]');
        if (points) points.disabled = !pickedIn(dialog.element);
        const { left } = readChoice(dialog.element, asked, value);
        const line = dialog.element.querySelector('.ces-left');
        if (line) {
          line.textContent = text('Offer.Left', { value: String(value), points: String(left) });
        }
        if (asked.origin.from === 'turn') showEnding(dialog.element, asked, value);
      };
      dialog.element.addEventListener('input', tell);
      dialog.element.addEventListener('change', tell);
      tell();
      asked.opened?.(dialog);
    },
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer : null;
}

/** Des infusions réinfusées par un seul usage de l'action. Faux : arrêtée en route, le reste ne se fait pas. */
async function reinfusePart(
  author: ActorDocument,
  added: Added[],
  reason?: Reason,
): Promise<boolean> {
  let used = false;
  for (const [infusion, points] of added) {
    const result = await reinfuseOne(author, infusion, points, reason, used);
    if (!result) return false;
    report(result);
    if (!result.ok) return false;
    used = true;
  }
  return true;
}

/** Ouvre la fenêtre, puis fait ce qui est décidé. Faux : fermée sans valider, rien n'est fait. */
export async function reinfuseWindow(
  author: ActorDocument,
  asked: Asked,
  reasons: { ended?: Reason; added?: Reason } = {},
): Promise<boolean> {
  const choice = await ask(author, asked);
  if (!choice) return false;
  for (const { id } of choice.ended) {
    report(await infusionsApi.end(id, { reason: reasons.ended }));
  }
  // Un usage refusé laisse l'effet finir.
  for (const item of choice.maintained) await maintainNow(author, item);
  const one = choice.one ? [choice.one] : [];
  if (await reinfusePart(author, one, reasons.added)) {
    await reinfusePart(author, choice.illusions, reasons.added);
  }
  return true;
}

/** Le geste, hors de la fenêtre du tour : depuis l'action, ou pour une infusion de la fiche. */
export async function reinfuseBy(author: ActorDocument, chosen?: Infusion): Promise<void> {
  const rootOf = ({ id, parent }: Infusion) => parent ?? id;
  // D'une infusion partagée, la cible la plus proche, sauf celle dont on part.
  const infusions = infusionsBy(author)
    .filter(({ points }) => points !== null)
    .map((each) =>
      chosen && rootOf(chosen) === each.id ? chosen : closest(author, each, 'reinfuse'),
    );
  if (!infusions.length) return void ui.notifications!.warn(text('NothingToReinfuse'));
  if (investitureOf(author).value < 1) return report({ ok: false, refused: 'notEnough' });
  await reinfuseWindow(author, {
    external: infusions,
    hint: text('Offer.Hint'),
    origin: chosen ? { from: 'sheet', id: chosen.id } : { from: 'action' },
  });
}

/** L'usage de l'action ouvre d'abord la fenêtre : c'est elle qui l'utilise ensuite. */
export function registerReinfuse(): void {
  const { on } = hooks();
  on('cosmere-rpg.preUseItem', ((
    item: ItemDocument & { actor?: ActorDocument | null },
    options: UseOptions = {},
  ) => {
    if (item.system.id !== REINFUSE || options[MODULE_ID]) return true;
    const author = options.actor ?? item.actor;
    if (!author) return true;
    reinfuseBy(author).catch((error: unknown) => logError('reinfuse window', error));
    return false;
  }) as (...args: never[]) => void);
  on('cosmere-rpg.useItem', (item: ItemDocument, options: UseOptions) => {
    const mark = options[MODULE_ID];
    if (item.system.id === REINFUSE && mark) mark.used = true;
  });
}
