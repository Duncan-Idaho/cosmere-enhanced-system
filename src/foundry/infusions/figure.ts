// L'auteur compose le jeton que crée son infusion (nom, image, taille, combien), puis le place à la souris. Rien n'est créé
// ici : un joueur n'en a pas le droit, le MJ actif le fait à la pose.
import type { InfusionInto, InfusionRule, TokenSpot } from '../../api/types';
import { sideWithin } from '../../infusions/tiles';
import { countWithin, figureSide, proposedName } from '../../infusions/tokens';
import { surgeSize } from '../../infusions/zones';
import { translate } from '../environment';
import type { ActorDocument, ItemDocument } from '../types';
import {
  canBrowse,
  canvasNow,
  filePicker,
  follow,
  listClearsFile,
  node,
  objectPath,
  OBJECTS,
} from './pointer';
import { ranksOf } from './read';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Token.${key}`, data);

const NEUTRAL = 'icons/svg/mystery-man.svg';

/** Ses données enregistrées : pendant une animation, celles du document sont encore en route. */
interface Model {
  uuid: string;
  name: string;
  img: string;
  /** Le plus grand côté, en cases. */
  squares: number;
}

interface Design {
  name: string;
  img: string;
  size: number;
  count: number;
}

interface Dialog {
  wait(config: object): Promise<Design | string | null | undefined>;
}

/** Le premier jeton visé. */
function targeted(): Model | null {
  const [token] = [...game.user!.targets];
  if (!token) return null;
  const { uuid, _source: data } = token.document as unknown as {
    uuid: string;
    _source: { name: string; width: number; height: number; texture: { src: string } };
  };
  return {
    uuid,
    name: data.name,
    img: data.texture.src,
    squares: Math.max(data.width, data.height),
  };
}

function field(name: string, label: string, attributes: Record<string, string>): HTMLElement {
  const group = node('div', '', { class: 'form-group' });
  const fields = node('div', '', { class: 'form-fields' });
  fields.append(node('input', '', { name, 'aria-label': label, ...attributes }));
  group.append(node('label', label), fields);
  return group;
}

/** Le HTML : la fenêtre reçoit un texte, pas des éléments. */
function contentOf(first: Design, model: Model | null, sizeLimit: number, most: number): string {
  const content = node('div', '', { class: 'ces-picture' });
  const list = node('div', '', { class: 'ces-objects', role: 'radiogroup' });
  const known = [
    { src: NEUTRAL, label: text('Figure'), name: text('Figure') },
    ...OBJECTS.map((each) => {
      const label = translate(`CES.Infusions.Tile.Object.${each}`);
      return { src: objectPath(each), label, name: label };
    }),
  ];
  const label = model ? text('Model', { name: model.name }) : text('Look');
  const all = known.some(({ src }) => src === first.img)
    ? known
    : [{ src: first.img, label, name: text('Figure') }, ...known];
  for (const each of all) {
    const choice = node('label', '', { 'data-tooltip': foundry.utils.escapeHTML(each.label) });
    const radio = {
      type: 'radio',
      name: 'look',
      value: each.src,
      'aria-label': each.label,
      // L'image de la cible garde son nom à elle.
      'data-name': (each.src === model?.img && model.name) || each.name,
    };
    choice.append(
      node('input', '', { ...radio, ...(each.src === first.img ? { checked: '' } : {}) }),
      node('img', '', { src: each.src, alt: '' }),
    );
    list.append(choice);
  }
  content.append(field('name', text('Name'), { type: 'text', value: first.name }), list);
  if (canBrowse()) content.append(filePicker());
  content.append(
    field('size', text('Size'), {
      type: 'number',
      min: '0.5',
      max: String(sizeLimit),
      step: '0.5',
      value: String(first.size),
    }),
    node('p', translate('CES.Infusions.Tile.Most', { feet: String(sizeLimit) }), { class: 'hint' }),
  );
  if (most > 1) {
    content.append(
      field('count', text('Count'), { type: 'number', min: '1', max: String(most), value: '1' }),
      node('p', text('CountHint', { count: String(most) }), { class: 'hint' }),
    );
  }
  return content.outerHTML;
}

/** L'image posée et le nom qui va avec. */
function chosen(root: HTMLElement): { img: string; name: string } {
  const file = root.querySelector<HTMLInputElement>('[name="file"]')?.value?.trim() ?? '';
  const look = root.querySelector<HTMLInputElement>('[name="look"]:checked')!;
  return { img: file || look.value, name: proposedName(file, look.dataset.name!) };
}

/** Changer d'image change le nom, tant que le joueur n'a pas tapé le sien. */
function followName(root: HTMLElement): void {
  const name = root.querySelector<HTMLInputElement>('[name="name"]')!;
  let typed = false;
  name.addEventListener('input', () => {
    typed = !!name.value.trim();
  });
  root.addEventListener('change', (event) => {
    if (event.target !== name && !typed) name.value = chosen(root).name;
  });
}

function read(form: HTMLFormElement, sizeLimit: number, most: number): Design {
  const input = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`);
  const look = chosen(form);
  return {
    name: input('name')!.value.trim() || look.name,
    img: look.img,
    size: sideWithin(input('size')!.valueAsNumber, sizeLimit),
    count: countWithin(input('count')?.valueAsNumber ?? 1, most),
  };
}

/** Composer, puis placer, un clic par jeton. `most` : combien au plus. Vide : pas de carte, ou renoncé. */
export async function designFigures(
  author: ActorDocument,
  item: ItemDocument,
  rule: InfusionRule,
  most: number,
): Promise<InfusionInto[]> {
  const spots: InfusionInto[] = [];
  const givenUp = () => {
    if (!spots.length) ui.notifications!.info(text('GivenUp', { item: item.name }));
    return spots;
  };
  const view = canvasNow();
  if (!view.ready || !view.scene) return givenUp();
  const model = targeted();
  const limit = surgeSize(ranksOf(author)(rule.surge));
  const first: Design = {
    name: model?.name || text('Figure'),
    img: model?.img ?? rule.token?.img ?? NEUTRAL,
    size: figureSide(model && model.squares * view.scene.grid.distance, limit),
    count: 1,
  };
  const answer = await (foundry.applications.api.DialogV2 as unknown as Dialog).wait({
    window: { title: text('Title', { name: item.name }) },
    classes: ['ces-picture-window'],
    position: { width: 420 },
    content: contentOf(first, model, limit, most),
    buttons: [
      {
        action: 'ok',
        label: translate('CES.Infusions.Tile.Choose'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => read(form, limit, most),
      },
      { action: 'cancel', label: translate('CES.Infusions.Cancel'), callback: () => 'cancel' },
    ],
    render: (_: Event, dialog: { element: HTMLElement }) => {
      followName(dialog.element);
      listClearsFile(dialog.element);
    },
    rejectClose: false,
  });
  if (!answer || typeof answer !== 'object' || !view.ready || !view.scene) return givenUp();
  const { name, img, size, count } = answer;
  const { scene, dimensions, grid } = view;
  const side = size * dimensions.distancePixels;
  // Un jeton d'une case ou plus se pose sur les cases ; un petit, sur les demi-cases.
  const step = side < grid.size ? grid.size / 2 : grid.size;
  for (let index = 1; index <= count; index += 1) {
    ui.notifications!.info(text('Place', { name, index: String(index), count: String(count) }));
    const corner = await follow(view, img, side, side, step);
    if (!corner) break;
    const token: TokenSpot = {
      scene: scene.id,
      ...corner,
      size,
      name,
      img,
      ...(model ? { like: model.uuid } : {}),
    };
    spots.push({ token });
  }
  return givenUp();
}
