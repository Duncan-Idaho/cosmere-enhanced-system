// L'onglet « Infusion » de la fenêtre d'effet de Foundry (issue #140) : tout ce qu'est l'infusion ; pour le MJ, de quoi en
// corriger les points et la cadence, ou faire d'un effet ordinaire une infusion. Ce qui est saisi ici s'enregistre avec la
// fenêtre, par le bouton de Foundry.
import type { Infusion, InfusionUpkeep } from '../api/types';
import { MODULE_ID } from '../constants';
import { generation, logError, resolve, translate } from '../foundry/environment';
import { createdFor } from '../foundry/infusions/created';
import {
  convert,
  correct,
  type Correction,
  type Entered,
  isOnSelf,
} from '../foundry/infusions/edit';
import {
  actorAt,
  childrenOf,
  effectOf,
  hostActor,
  originOf,
  readInfusion,
} from '../foundry/infusions/read';
import { report } from '../foundry/infusions/report';
import { holder } from '../foundry/read';
import type { ActorDocument, EffectDocument, ItemDocument, TokenDocument } from '../foundry/types';
import { isPoints } from '../infusions/data';
import { button, element, input, section, select } from './dom';
import { type EffectApplicationWindow, entered, fail } from './effect-section';
import { authorName, readable } from './secrets';
import { skillOptions, surgeOptions } from './words';

const TAB = 'ces-infusion';
const GROUP = 'sheet';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Edit.${key}`, data);

// ---------------------------------------------------------------------------------------------------------------------
// Ouvrir
// ---------------------------------------------------------------------------------------------------------------------

/** Ouvre la fenêtre de l'effet sur cet onglet. */
async function openInfusion(effect: EffectDocument): Promise<void> {
  const window = (effect as unknown as { sheet: EffectApplicationWindow & Renderable }).sheet;
  if (!window.rendered) window.tabGroups[GROUP] = TAB;
  await window.render({ force: true });
  window.changeTab(TAB, GROUP);
}

interface Renderable {
  rendered: boolean;
  render(options: object): Promise<unknown>;
}

export function openButton(effect: EffectDocument): HTMLButtonElement {
  const node = button(text('Open'), 'up-right-from-square', () => openInfusion(effect), fail);
  node.classList.add('ces-open');
  return node;
}

// ---------------------------------------------------------------------------------------------------------------------
// Les champs
// ---------------------------------------------------------------------------------------------------------------------

/** Une ligne de formulaire, comme celles de Foundry. */
function group(label: string, content: (HTMLElement | string)[], hint = ''): HTMLElement {
  const node = element('div', 'form-group');
  const fields = element('div', 'form-fields');
  fields.append(...content);
  node.append(element('label', '', label), fields);
  if (hint) node.append(element('p', 'hint', hint));
  return node;
}

/** Un nombre obligatoire : sur un autre onglet, Foundry n'en dirait pas l'erreur. */
function count(app: EffectApplicationWindow, field: string, min: number, value: number) {
  const node = input(field, 'number');
  Object.assign(node, { min: String(min), step: '1', required: true, value: String(value) });
  node.addEventListener('invalid', () => app.changeTab(TAB, GROUP));
  return node;
}

interface Cadence {
  nodes: HTMLElement[];
  /** `null` : illisible. */
  read(): InfusionUpkeep | null;
}

const UNITS = ['rounds', 'minutes'] as const;
const FREE = ['always', 'held', 'ask'] as const;

function cadenceOf(app: EffectApplicationWindow, { every = 1, units, free }: InfusionUpkeep) {
  const ranks = typeof every === 'number' ? '' : every.ranks;
  const known = skillOptions();
  const skills: [string, string][] = [
    ['', text('Fixed')],
    ...known.map(([id, skill]): [string, string] => [id, text('Ranks', { skill })]),
    ...(ranks && !known.some(([id]) => id === ranks)
      ? [[ranks, text('Ranks', { skill: ranks })] as [string, string]]
      : []),
  ];
  const source = select('ranks', skills, ranks);
  const number = count(app, 'every', 1, typeof every === 'number' ? every : 1);
  const unit = select(
    'units',
    UNITS.map((id) => [id, text(`Units.${id}`)]),
    units ?? 'rounds',
  );
  const gift = select(
    'free',
    [['', text('Free.never')], ...FREE.map((id): [string, string] => [id, text(`Free.${id}`)])],
    free ?? '',
  );
  const show = () => {
    number.hidden = !!source.value;
    number.disabled = number.hidden;
  };
  source.addEventListener('change', show);
  show();
  return {
    nodes: [
      group(text('Every'), [source, number, unit], text('EveryHint')),
      group(text('FreeLabel'), [gift], text('FreeHint')),
    ],
    read: () => {
      const given = Number(number.value);
      if (!source.value && !isPoints(given)) return null;
      return {
        every: source.value ? { ranks: source.value } : given,
        units: unit.value as InfusionUpkeep['units'],
        ...(gift.value ? { free: gift.value as InfusionUpkeep['free'] } : {}),
      };
    },
  } satisfies Cadence;
}

/** La cadence en une phrase, pour qui ne l'écrit pas. */
function spoken({ every = 1, units = 'rounds', free }: InfusionUpkeep): string {
  const skills = new Map(skillOptions());
  const amount =
    typeof every === 'number'
      ? String(every)
      : text('Ranks', { skill: skills.get(every.ranks) ?? every.ranks });
  const parts = [`${amount} ${text(`Units.${units}`)}`, ...(free ? [text(`Free.${free}`)] : [])];
  return parts.join(' · ');
}

/** Foundry 13 ne fait qu'afficher sa durée ; en Foundry 14, elle finit l'effet. */
const durationHint = () => text(generation() >= 14 ? 'Duration' : 'DurationShown');

// ---------------------------------------------------------------------------------------------------------------------
// Une infusion
// ---------------------------------------------------------------------------------------------------------------------

/** Ce que la fenêtre a de retouché, lu à l'enregistrement. */
const corrections = new WeakMap<EffectApplicationWindow, () => Correction | null>();

/** L'infusion liée, et de quoi l'ouvrir ; rien de son porteur à qui ne peut pas le lire. */
function link(infusion: Infusion): HTMLElement[] {
  const effect = effectOf(infusion);
  if (!effect || !readable(effect)) return [element('span', '', text('Elsewhere'))];
  const name = `${effect.name} · ${infusion.location ?? infusion.carrier.name}`;
  return [element('span', '', name), openButton(effect)];
}

function described(app: EffectApplicationWindow, infusion: Infusion, editable: boolean) {
  const { upkeep, target, location, parent } = infusion;
  const host = hostActor(app.document);
  const surge = new Map(skillOptions()).get(infusion.surge) ?? infusion.surge;
  const author = authorName(infusion);
  const place =
    target === 'item' && host ? `${infusion.carrier.name} (${host.name})` : infusion.carrier.name;
  const nodes = [
    group(text('Surge'), [surge]),
    ...(author ? [group(text('Author'), [author])] : []),
    location ? group(text('Location'), [location]) : group(text('Carrier'), [place]),
  ];
  corrections.delete(app);
  // Les points et la cadence sont ceux de l'infusion d'origine.
  const origin = originOf(infusion);
  if (parent) {
    nodes.push(
      group(text('Origin'), origin ? link(origin) : [text('Elsewhere')], text('OriginHint')),
    );
    if (origin?.points) nodes.push(group(text('Points'), [String(origin.points)]));
    return nodes;
  }
  const { points } = infusion;
  const amount = editable && points !== null ? count(app, 'points', 0, points) : null;
  const shown = points === null ? text('Self') : (amount ?? String(points));
  nodes.push(group(text('Points'), [shown], amount ? text('PointsHint') : ''));
  const cadence = editable ? cadenceOf(app, upkeep) : null;
  nodes.push(...(cadence?.nodes ?? [group(text('Every'), [spoken(upkeep)])]));
  if (infusion.progress) nodes.push(group(text('Progress'), [String(infusion.progress)]));
  const linked = game.user!.isGM ? childrenOf(infusion) : [];
  for (const child of linked) nodes.push(group(text('Linked'), link(child)));
  nodes.push(element('p', 'hint', durationHint()));
  if (cadence) {
    const before = JSON.stringify(cadence.read());
    corrections.set(app, () => {
      const given = amount && amount.value !== '' ? Number(amount.value) : points;
      const rhythm = cadence.read();
      const correction: Correction = {
        ...(given !== points && (given === 0 || isPoints(given)) ? { points: given } : {}),
        ...(rhythm && JSON.stringify(rhythm) !== before ? { upkeep: rhythm } : {}),
      };
      return Object.keys(correction).length ? correction : null;
    });
  }
  return nodes;
}

// ---------------------------------------------------------------------------------------------------------------------
// En faire une
// ---------------------------------------------------------------------------------------------------------------------

/** Qui peut être l'auteur : le porteur d'abord, les jetons non liés de la scène, puis les personnages du monde. */
function authorOptions(host: ActorDocument): [string, string][] {
  const options = new Map([[host.uuid, text('Bearer', { name: host.name })]]);
  const scene = (canvas as unknown as { scene?: { tokens: Iterable<TokenDocument> } | null }).scene;
  for (const token of scene?.tokens ?? []) {
    const { actor } = token;
    if (!actor?.isToken || options.has(actor.uuid)) continue;
    options.set(actor.uuid, text('Token', { name: (token as unknown as { name: string }).name }));
  }
  const others = [...(game.actors as unknown as Iterable<ActorDocument>)]
    .filter((actor) => !options.has(actor.uuid) && !createdFor(actor))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const { uuid, name } of others) options.set(uuid, name);
  return [['', '—'], ...options];
}

/** L'auteur que dit l'origine de l'effet : le possesseur de l'action ou du talent. */
function guessed({ origin }: EffectDocument): string {
  const source = origin ? (resolve(origin) as unknown as ItemDocument | null) : null;
  return (source?.documentName === 'Item' && holder(source)?.uuid) || '';
}

function creation(app: EffectApplicationWindow, host: ActorDocument): HTMLElement[] {
  const effect = app.document;
  const options = authorOptions(host);
  const origin = guessed(effect);
  const author = select('author', options, options.some(([uuid]) => uuid === origin) ? origin : '');
  const surge = select('surge', [['', '—'], ...surgeOptions()], '');
  const points = count(app, 'points', 1, 1);
  const amount = group(text('Points'), [points]);
  const self = element('p', 'hint', text('SelfHint'));
  const cadence = cadenceOf(app, {});
  // Ces champs ne comptent que pour leur bouton : vides, ils n'empêchent pas d'enregistrer la fenêtre.
  for (const field of [
    points,
    ...cadence.nodes.flatMap((node) => [...node.querySelectorAll('input')]),
  ])
    field.required = false;
  const show = () => {
    const own = isOnSelf(effect, author.value);
    amount.hidden = own;
    self.hidden = !own;
  };
  author.addEventListener('change', show);
  show();
  const create = async () => {
    const found = actorAt(author.value);
    const upkeep = cadence.read();
    const given = isOnSelf(effect, author.value) ? 1 : Number(points.value);
    if (!found || !surge.value || !upkeep || !isPoints(given)) {
      ui.notifications!.warn(text('Incomplete'));
      return;
    }
    const data = entered(app) as Entered;
    report(
      await convert(effect, data, { author: found, surge: surge.value, points: given, upkeep }),
    );
  };
  const submit = button(text('Create'), 'sun', create, fail);
  submit.classList.add('ces-create-infusion');
  submit.append(element('span', '', ` ${text('Create')}`));
  return [
    element('p', 'hint', text('CreateHint')),
    group(text('Author'), [author], text('AuthorHint')),
    group(text('Surge'), [surge]),
    amount,
    self,
    ...cadence.nodes,
    element('p', 'hint', durationHint()),
    submit,
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// L'onglet
// ---------------------------------------------------------------------------------------------------------------------

const wrapped = new WeakSet<EffectApplicationWindow>();

/** Le bouton de Foundry, et tout ce qui enregistre la fenêtre, enregistre aussi ce qui est corrigé ici. */
function saveWith(app: EffectApplicationWindow): void {
  if (wrapped.has(app)) return;
  wrapped.add(app);
  const original = app._processSubmitData.bind(app);
  app._processSubmitData = async (event, form, data, options) => {
    const correction = corrections.get(app)?.();
    if (!correction) return original(event, form, data, options);
    const result = await correct(app.document, data as Entered, correction);
    if (result) report(result);
    return {};
  };
}

/** Un effet à transformer : posé, sur un personnage ou dans son inventaire ; pas le modèle qu'une action pose. */
const isOrdinary = (effect: EffectDocument): boolean => !effect.flags[MODULE_ID]?.apply;

function contentOf(app: EffectApplicationWindow): HTMLElement[] | null {
  const effect = app.document;
  const editable = game.user!.isGM && app.isEditable;
  const infusion = readInfusion(effect);
  if (infusion) return readable(effect) ? described(app, infusion, editable) : null;
  const host = hostActor(effect);
  return editable && host && isOrdinary(effect) ? creation(app, host) : null;
}

/** Ajoute l'onglet, ou le refait ; `enabled` faux : les greffes sont coupées. */
export function addInfusionTab(app: EffectApplicationWindow, enabled: boolean): void {
  const window = app.element;
  for (const old of window.querySelectorAll(`[data-tab="${TAB}"]`)) old.remove();
  corrections.delete(app);
  let content: HTMLElement[] | null = null;
  try {
    content = enabled ? contentOf(app) : null;
  } catch (error) {
    logError('sheet, infusion tab', error);
  }
  const nav = window.querySelector('nav.tabs');
  const last = [...window.querySelectorAll(`.tab[data-group="${GROUP}"]`)].at(-1);
  if (!content || !nav || !last) {
    if (app.tabGroups[GROUP] === TAB) app.changeTab('details', GROUP);
    return;
  }
  const active = app.tabGroups[GROUP] === TAB ? 'active' : '';
  const link = element('a', active);
  Object.assign(link.dataset, { action: 'tab', group: GROUP, tab: TAB });
  link.append(element('i', 'fa-solid fa-sun'), ' ', element('span', '', text('Tab')));
  nav.append(link);
  const tab = element('section', `tab scrollable ces-infusion-tab ${active}`);
  Object.assign(tab.dataset, { group: GROUP, tab: TAB });
  const part = section('', text('Tab'));
  part.querySelector('h3')!.remove();
  part.append(...content);
  tab.append(part);
  last.after(tab);
  saveWith(app);
}
