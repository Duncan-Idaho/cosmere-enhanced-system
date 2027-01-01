// L'auteur choisit l'image et la taille de son illusion, puis la place à la souris. Le même geste en Foundry 13 et 14 : un
// joueur ne peut créer de tuile dans aucun des deux, il ne montre ici qu'un aperçu, à lui seul.
import { fileLabel, sideWithin, usualSide } from '../../infusions/tiles';
import { translate } from '../environment';
import type { ActorDocument } from '../types';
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
import type { Picture } from './tile';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Tile.${key}`, data);

interface Choice {
  src: string;
  label: string;
  /** En pieds. */
  width: number;
  height: number;
}

interface Dialog {
  wait(config: object): Promise<Choice | string | null | undefined>;
}

function size(name: 'width' | 'height', most: number): HTMLElement {
  const group = node('div', '', { class: 'form-group' });
  const field = node('input', '', {
    type: 'number',
    name,
    min: '0.5',
    max: String(most),
    step: '0.5',
    value: String(usualSide(most)),
    'aria-label': text(name),
  });
  const fields = node('div', '', { class: 'form-fields' });
  fields.append(field);
  group.append(node('label', text(name)), fields);
  return group;
}

/** Le HTML : la fenêtre reçoit un texte, pas des éléments. */
function contentOf(img: string | undefined, most: number): string {
  const content = node('div', '', { class: 'ces-picture' });
  const list = node('div', '', { class: 'ces-objects', role: 'radiogroup' });
  const known = OBJECTS.map((name) => ({ src: objectPath(name), label: text(`Object.${name}`) }));
  const all =
    img && !known.some(({ src }) => src === img)
      ? [{ src: img, label: fileLabel(img) }, ...known]
      : known;
  const first = img ?? known[0]!.src;
  for (const { src, label } of all) {
    const choice = node('label', '', { 'data-tooltip': label });
    const radio = { type: 'radio', name: 'object', value: src, 'aria-label': label };
    choice.append(
      node('input', '', { ...radio, ...(src === first ? { checked: '' } : {}) }),
      node('img', '', { src, alt: '' }),
    );
    list.append(choice);
  }
  content.append(list);
  // Sans le droit de parcourir les fichiers, le champ n'aurait pas de bouton.
  if (canBrowse()) content.append(filePicker());
  content.append(
    size('width', most),
    size('height', most),
    node('p', text('Most', { feet: String(most) }), { class: 'hint' }),
  );
  return content.outerHTML;
}

function read(form: HTMLFormElement, most: number): Choice {
  const file = (form.querySelector('[name="file"]') as HTMLInputElement | null)?.value?.trim();
  const radio = form.querySelector<HTMLInputElement>('[name="object"]:checked')!;
  const side = (name: string) =>
    sideWithin(form.querySelector<HTMLInputElement>(`[name="${name}"]`)!.valueAsNumber, most);
  return {
    src: file || radio.value,
    label: file ? fileLabel(file) : radio.getAttribute('aria-label')!,
    width: side('width'),
    height: side('height'),
  };
}

async function choose(name: string, img: string | undefined, most: number): Promise<Choice | null> {
  const answer = await (foundry.applications.api.DialogV2 as unknown as Dialog).wait({
    window: { title: name },
    classes: ['ces-picture-window'],
    position: { width: 420 },
    content: contentOf(img, most),
    buttons: [
      {
        action: 'ok',
        label: text('Choose'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => read(form, most),
      },
      { action: 'cancel', label: translate('CES.Infusions.Cancel'), callback: () => 'cancel' },
    ],
    render: (_: Event, dialog: { element: HTMLElement }) => listClearsFile(dialog.element),
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer : null;
}

/** Choisir, puis placer. `most` : le plus grand côté, en pieds. `null` : pas de carte, ou renoncé. */
export async function makePicture(
  author: ActorDocument,
  name: string,
  img: string | undefined,
  most: number,
): Promise<Picture | null> {
  const view = canvasNow();
  if (!view.ready || !view.scene) return null;
  const choice = await choose(name, img, most);
  if (!choice || !view.ready) return null;
  const { scene, dimensions, level } = view;
  const [width, height] = [choice.width, choice.height].map(
    (feet) => feet * dimensions.distancePixels,
  ) as [number, number];
  ui.notifications!.info(text('Place', { name: choice.label }));
  const corner = await follow(view, choice.src, width, height, view.grid.size / 2);
  if (!corner) return null;
  // À la hauteur de l'auteur, comme une zone.
  const token = [...scene.tokens].find(({ actor }) => actor?.uuid === author.uuid);
  return {
    scene: scene.id,
    src: choice.src,
    label: choice.label,
    ...corner,
    width,
    height,
    elevation: token?._source?.elevation ?? token?.elevation ?? 0,
    ...(level ? { level: level.id } : {}),
  };
}
