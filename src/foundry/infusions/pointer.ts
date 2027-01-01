// Placer une image à la souris : le même geste en Foundry 13 et 14, pour une tuile (picture.ts) ou un jeton (figure.ts). Un
// joueur ne crée rien ici : il ne montre qu'un aperçu, à lui seul.
import { MODULE_ID } from '../../constants';
import { toStep } from '../../infusions/tiles';
import { hooks, translate } from '../environment';
import type { TokenDocument } from '../types';

const text = (key: string) => translate(`CES.Infusions.Tile.${key}`);

/** Des objets vus de dessus, sans fond : ceux de Foundry en ont un, qui les trahirait sur une carte. */
export const OBJECTS = ['crate', 'barrel', 'chest', 'boulder', 'bush', 'wall'] as const;
export const objectPath = (name: string) => `modules/${MODULE_ID}/assets/object-${name}.svg`;

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  content = '',
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (content) made.textContent = content;
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  return made;
}

export const canBrowse = (): boolean =>
  (game.user as unknown as { can(right: string): boolean }).can('FILES_BROWSE');

/** Le champ « Une autre image », nommé `file`. */
export function filePicker(): HTMLElement {
  const group = node('div', '', { class: 'form-group' });
  const fields = node('div', '', { class: 'form-fields' });
  fields.append(node('file-picker' as 'div', '', { name: 'file', type: 'image' }));
  group.append(node('label', text('File')), fields);
  return group;
}

/**
 * Cliquer une image de la liste vide le champ fichier, qui l'emporterait sinon. Au clic : l'image déjà cochée ne change pas.
 */
export function listClearsFile(root: HTMLElement): void {
  root.querySelector('.ces-objects')!.addEventListener('click', (event) => {
    if (!(event.target as Element).matches('input')) return;
    const file = root.querySelector<HTMLElement & { value: string }>('file-picker[name="file"]');
    if (file?.value) file.value = '';
  });
}

export interface Point {
  x: number;
  y: number;
}

export interface Canvas {
  ready: boolean;
  scene: { id: string; grid: { distance: number }; tokens: Iterable<TokenDocument> } | null;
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
 * L'image suit la souris, aimantée tous les `step` pixels (libre avec Maj) ; un clic la pose, Échap ou un changement de scène y
 * renonce (`null`). Rend le coin haut gauche.
 */
export async function follow(
  view: Canvas,
  src: string,
  width: number,
  height: number,
  step: number,
): Promise<Point | null> {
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
    return { x: toStep(corner.x, step), y: toStep(corner.y, step) };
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

export const canvasNow = () => canvas as unknown as Canvas;
