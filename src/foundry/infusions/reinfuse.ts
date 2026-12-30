// Réinfuser est une action du personnage (« Réinfuser », dans le pack du socle) : une par infusion, une seule pour toutes les illusions, que le suivi de combat
// compte. La fenêtre de l'action, celle du début du tour et le bouton de la fiche passent tous par elle.
import type { Infusion, InfusionResult, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { isIllusion, reinfuseCost } from '../../infusions/terms';
import { packActions, REINFUSE } from '../actions';
import { hooks, logError, translate } from '../environment';
import type { ActorDocument, ItemDocument } from '../types';
import { infusionsApi } from './api';
import { closest, rangeTo } from './range';
import { effectOf, infusionsBy, investitureOf } from './read';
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

/** Ce que le joueur décide : les infusions sur soi qu'il arrête, et les points remis dans les autres. */
interface Choice {
  ended: Infusion[];
  added: [infusion: Infusion, points: number][];
}

interface Dialog {
  close(): Promise<unknown>;
  element: HTMLElement;
}

interface Asked {
  /** Les infusions sur soi à payer maintenant. */
  own?: Infusion[];
  external: Infusion[];
  hint: string;
  /** Combien proposer d'emblée quand il n'y a qu'une infusion. */
  alone?: number;
  opened?(dialog: Dialog): void;
}

function node(tag: string, content = '', className = ''): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = content;
  made.className = className;
  return made;
}

function field(label: string, name: string, attributes: Record<string, string>, off = false) {
  const group = node('div', '', 'form-group');
  const input = document.createElement('input');
  input.name = name;
  for (const [key, value] of Object.entries(attributes)) input.setAttribute(key, value);
  input.setAttribute('aria-label', label);
  input.toggleAttribute('disabled', off);
  group.append(node('label', label), input);
  if (off) group.append(node('p', text('Blocked'), 'hint'));
  return group;
}

function part(title: string, rows: HTMLElement[]): HTMLElement[] {
  if (!rows.length) return [];
  const box = node('fieldset');
  box.append(node('legend', title), ...rows);
  return [box];
}

/** Le HTML : la fenêtre reçoit un texte, pas des éléments. */
function contentOf(author: ActorDocument, { own = [], external, hint, alone = 0 }: Asked): string {
  const first = external.length === 1 ? alone : 0;
  const content = node('div');
  content.append(
    node('p', hint),
    node('p', '', 'ces-left'),
    ...part(
      text('Offer.Own'),
      own.map((infusion) =>
        field(text('Offer.Keep', { infusion: nameOf(infusion) }), `keep.${infusion.id}`, {
          type: 'checkbox',
          checked: '',
        }),
      ),
    ),
    ...part(
      text('Offer.External'),
      external.map((infusion) => {
        const { label, blocked } = rangeTo(author, infusion, 'reinfuse');
        const cost = text(`Offer.Cost.${reinfuseCost(infusion.surge).type}`);
        const row = field(
          `${placedName(infusion)} (${label}, ${cost})`,
          `add.${infusion.id}`,
          {
            type: 'number',
            min: '0',
            max: String(investitureOf(author).value),
            step: '1',
            value: String(blocked ? 0 : first),
          },
          blocked,
        );
        return row;
      }),
    ),
  );
  return content.innerHTML;
}

/** Ce qui est coché se paie d'abord ; jamais plus que l'investiture, toutes infusions réunies. */
function readChoice(
  form: HTMLElement,
  { own = [], external }: Asked,
  value: number,
): Choice & { left: number } {
  const input = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  const ended = own.filter(({ id }) => input(`keep.${id}`)?.checked === false);
  let left = Math.max(0, value - (own.length - ended.length));
  const added: Choice['added'] = [];
  for (const infusion of external) {
    const asked = input(`add.${infusion.id}`);
    if (!asked || asked.disabled) continue;
    const points = Math.min(Math.max(0, Math.trunc(asked.valueAsNumber || 0)), left);
    left -= points;
    if (points) added.push([infusion, points]);
  }
  return { ended, added, left };
}

async function ask(author: ActorDocument, asked: Asked): Promise<Choice | null> {
  const { value } = investitureOf(author);
  const { DialogV2 } = foundry.applications.api as unknown as {
    DialogV2: { wait(config: object): Promise<Choice | string | null | undefined> };
  };
  const answer = await DialogV2.wait({
    window: { title: text('Offer.Title', { name: author.name }) },
    classes: ['ces-reinfuse'],
    position: { width: 460 },
    content: contentOf(author, asked),
    buttons: [
      {
        action: 'ok',
        label: text('Offer.Continue'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => readChoice(form, asked, value),
      },
    ],
    render: (_: Event, dialog: Dialog) => {
      const tell = () => {
        const { left } = readChoice(dialog.element, asked, value);
        dialog.element.querySelector('.ces-left')!.textContent = text('Offer.Left', {
          points: String(left),
        });
      };
      dialog.element.addEventListener('input', tell);
      tell();
      asked.opened?.(dialog);
    },
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer : null;
}

/** Ouvre la fenêtre, puis fait ce qui est décidé. Fermée sans valider : rien. */
export async function reinfuseWindow(
  author: ActorDocument,
  asked: Asked,
  reasons: { ended?: Reason; added?: Reason } = {},
): Promise<void> {
  const choice = await ask(author, asked);
  if (!choice) return;
  for (const { id } of choice.ended) {
    report(await infusionsApi.end(id, { reason: reasons.ended }));
  }
  let illusions = false;
  for (const [infusion, points] of choice.added) {
    const illusion = isIllusion(infusion.surge);
    const result = await reinfuseOne(
      author,
      infusion,
      points,
      reasons.added,
      illusion && illusions,
    );
    if (!result) return;
    illusions ||= illusion;
    report(result);
    if (!result.ok) return;
  }
}

/** Le geste, hors de la fenêtre du tour : depuis l'action, ou pour une infusion de la fiche. */
export async function reinfuseBy(author: ActorDocument, infusions: Infusion[]): Promise<void> {
  if (!infusions.length) return void ui.notifications!.warn(text('NothingToReinfuse'));
  if (investitureOf(author).value < 1) return report({ ok: false, refused: 'notEnough' });
  await reinfuseWindow(author, { external: infusions, hint: text('Offer.Hint'), alone: 1 });
}

/** L'usage de l'action ouvre d'abord la fenêtre : c'est elle qui l'utilise, une fois par infusion, une seule pour les illusions. */
export function registerReinfuse(): void {
  const { on } = hooks();
  on('cosmere-rpg.preUseItem', ((
    item: ItemDocument & { actor?: ActorDocument | null },
    options: UseOptions = {},
  ) => {
    if (item.system.id !== REINFUSE || options[MODULE_ID]) return true;
    const author = options.actor ?? item.actor;
    if (!author) return true;
    const infusions = infusionsBy(author)
      .filter(({ points }) => points !== null)
      .map((each) => closest(author, each, 'reinfuse'));
    reinfuseBy(author, infusions).catch((error: unknown) => logError('reinfuse window', error));
    return false;
  }) as (...args: never[]) => void);
  on('cosmere-rpg.useItem', (item: ItemDocument, options: UseOptions) => {
    const mark = options[MODULE_ID];
    if (item.system.id === REINFUSE && mark) mark.used = true;
  });
}
