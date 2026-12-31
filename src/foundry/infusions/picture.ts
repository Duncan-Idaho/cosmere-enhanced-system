// L'auteur choisit l'image et la taille de son illusion, puis la place à la souris. Le même geste en Foundry 13 et 14 : un
// joueur ne peut créer de tuile dans aucun des deux, il ne montre ici qu'un aperçu, à lui seul.
import { MODULE_ID } from '../../constants';
import { fileLabel, sideWithin, toHalf, usualSide } from '../../infusions/tiles';
import { hooks, translate } from '../environment';
import type { ActorDocument, TokenDocument } from '../types';
import type { Picture } from './tile';

const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Infusions.Tile.${key}`, data);

/** Des objets vus de dessus, sans fond : ceux de Foundry en ont un, qui les trahirait sur une carte. */
const OBJECTS = ['crate', 'barrel', 'chest', 'boulder', 'bush', 'wall'] as const;
const objectPath = (name: string) => `modules/${MODULE_ID}/assets/object-${name}.svg`;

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

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  content = '',
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (content) made.textContent = content;
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  return made;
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
  if ((game.user as unknown as { can(right: string): boolean }).can('FILES_BROWSE')) {
    const group = node('div', '', { class: 'form-group' });
    const fields = node('div', '', { class: 'form-fields' });
    fields.append(node('file-picker' as 'div', '', { name: 'file', type: 'image' }));
    group.append(node('label', text('File')), fields);
    content.append(group);
  }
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
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer : null;
}

interface Point {
  x: number;
  y: number;
}

interface Canvas {
  ready: boolean;
  scene: { id: string; tokens: Iterable<TokenDocument> } | null;
  level?: { id: string };
  dimensions: { distancePixels: number; rect: PIXI.Rectangle };
  grid: { size: number; isSquare: boolean };
  interface: PIXI.Container;
  app: { view: HTMLCanvasElement };
  canvasCoordinatesFromClient(point: Point): Point;
}

/** Un seul placement à la fois : en commencer un autre renonce au premier. */
let giveUp: (() => void) | null = null;

/**
 * L'image suit la souris, aimantée à la demi-case (libre avec Maj) ; un clic la pose, Échap ou un changement de scène y
 * renonce (`null`). Rend le coin haut gauche.
 */
async function follow(view: Canvas, src: string, width: number, height: number) {
  const { loadTexture } = foundry.canvas as unknown as {
    loadTexture(src: string): Promise<PIXI.Texture | null>;
  };
  const texture = await loadTexture(src);
  if (!texture) {
    ui.notifications!.warn(text('Unreadable'));
    return null;
  }
  if (!view.ready) return null;
  giveUp?.();
  const preview = new PIXI.Sprite(texture);
  Object.assign(preview, { width, height, alpha: 0.7, visible: false, eventMode: 'none' });
  view.interface.addChild(preview);

  const cornerAt = (event: PointerEvent): Point => {
    const { x, y } = view.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
    const corner = { x: x - width / 2, y: y - height / 2 };
    // Calculée ici : à la demi-case, celle de Foundry s'arrête entre deux traits. Sans grille carrée, la place est libre.
    if (event.shiftKey || !view.grid.isSquare) return corner;
    return { x: toHalf(corner.x, view.grid.size), y: toHalf(corner.y, view.grid.size) };
  };

  return new Promise<Point | null>((resolve) => {
    const stop = new AbortController();
    const teardown = hooks().once('canvasTearDown', () => end(null));
    function end(point: Point | null) {
      stop.abort();
      Hooks.off('canvasTearDown', teardown);
      giveUp = null;
      if (!preview.destroyed) preview.destroy();
      resolve(point);
    }
    giveUp = () => end(null);
    // Avant Foundry : ce clic ne choisit ni ne vise le jeton qui serait dessous.
    const listening = { capture: true, signal: stop.signal };
    window.addEventListener(
      'pointermove',
      (event) => {
        const { x, y } = cornerAt(event);
        preview.position.set(x, y);
        preview.visible = true;
      },
      listening,
    );
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || event.target !== view.app.view) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const { x, y } = cornerAt(event);
        if (view.dimensions.rect.contains(x + width / 2, y + height / 2)) end({ x, y });
      },
      listening,
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        end(null);
      },
      listening,
    );
  });
}

/** Choisir, puis placer. `most` : le plus grand côté, en pieds. `null` : pas de carte, ou renoncé. */
export async function makePicture(
  author: ActorDocument,
  name: string,
  img: string | undefined,
  most: number,
): Promise<Picture | null> {
  const view = canvas as unknown as Canvas;
  if (!view.ready || !view.scene) return null;
  const choice = await choose(name, img, most);
  if (!choice || !view.ready) return null;
  const { scene, dimensions, level } = view;
  const [width, height] = [choice.width, choice.height].map(
    (feet) => feet * dimensions.distancePixels,
  ) as [number, number];
  ui.notifications!.info(text('Place', { name: choice.label }));
  const corner = await follow(view, choice.src, width, height);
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
