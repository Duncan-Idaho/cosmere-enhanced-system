// Règle `disoriented.vision` : la vision des jetons d'un Disoriented est réduite au rayon de ses sens.
//  - le MJ actif écrit la vision des jetons à l'arrivée de l'état, garde leurs valeurs d'origine dans un drapeau du
//    jeton et les remet quand l'état finit, ou quand la règle repasse en manuel ;
//  - chez un joueur propriétaire d'un jeton réduit, seuls ses jetons réduits donnent la vue (pas les alliés qu'il
//    observe), sauf quand il en sélectionne un autre à lui ; ses autres jetons, qui n'éclairent plus rien, restent
//    dessinés et cliquables ; dans une scène sans vision des jetons, celle-ci est activée en mémoire seulement, chez
//    lui : la scène n'est pas modifiée.
import { MODULE_ID } from '../constants';
import { ruleMode } from '../rules/automation';
import { AUTOMATION_KEY, automation } from '../settings/settings';
import {
  asRecord,
  limitedSight,
  type Original,
  restoredSight,
  sameSight,
  sensesLimit,
  snapshot,
  type TokenSight,
} from '../vision/sight';
import { generation, hooks, logError } from './environment';
import { affectedActor } from './read';
import type { ActorDocument, EffectDocument } from './types';

const STATUS = 'disoriented';
/** Drapeau du jeton : `{ original, limit }`, tant que sa vision est réduite. */
export const VISION_FLAG = 'disorientedVision';

interface Flag {
  original: Original;
  limit: number;
}

interface SightToken {
  id: string;
  isOwner: boolean;
  hidden: boolean;
  actor: SensingActor | null;
  flags: Record<string, Record<string, unknown> | undefined>;
  _source: TokenSight;
  update(data: object): Promise<unknown>;
}

type SensingActor = ActorDocument & {
  system: { senses?: Parameters<typeof sensesLimit>[0] };
  getFlag(scope: string, key: string): unknown;
};

interface SightScene {
  id: string;
  tokenVision: boolean;
  tokens: Iterable<SightToken>;
}

const applies = () => ruleMode(automation(), 'disoriented.vision') === 'auto';
const isActiveGM = () => game.users!.activeGM?.isSelf === true;
const scenes = () => game.scenes as unknown as Iterable<SightScene>;
const flagOf = (token: SightToken) => token.flags[MODULE_ID]?.[VISION_FLAG] as Flag | undefined;

/** Le rayon à imposer aux jetons de ce personnage, ou `null`. */
const limitOf = (actor: SensingActor | null): number | null =>
  applies() && actor?.statuses.has(STATUS) ? sensesLimit(actor.system.senses) : null;

/** La portée de vue que le système donne aux jetons du personnage ; `undefined` s'il ne la règle pas. */
function systemRange(actor: SensingActor | null): number | null | undefined {
  if (!actor?.getFlag('cosmere-rpg', 'automation.token.vision')) return undefined;
  const senses = actor.system.senses;
  if (senses?.obscuredAffected === false) return null;
  return typeof senses?.range === 'object' ? senses.range.value : senses?.range;
}

/** Supprimer le drapeau : l'opérateur de Foundry 14, ou le préfixe d'avant. */
function withoutFlag(): Record<string, unknown> {
  if (generation() < 14) return { [`flags.${MODULE_ID}.-=${VISION_FLAG}`]: null };
  const { operators } = foundry.data as unknown as {
    operators: { ForcedDeletion: new () => object };
  };
  return { [`flags.${MODULE_ID}.${VISION_FLAG}`]: new operators.ForcedDeletion() };
}

/** Un objet se fusionne avec celui du jeton : on le remplace, sinon un mode ajouté resterait. */
function replaced(modes: Original['detectionModes']): unknown {
  if (Array.isArray(modes)) return modes;
  const { operators } = foundry.data as unknown as {
    operators: { ForcedReplacement: { create(value: object): object } };
  };
  return operators.ForcedReplacement.create(modes);
}

/** Écrit, ou remet, la vision d'un jeton. Chez le MJ actif. */
async function syncToken(token: SightToken, limit: number | null): Promise<void> {
  const flag = flagOf(token);
  const kept =
    flag && !Array.isArray(token._source.detectionModes) ? asRecord(flag.original) : flag?.original;
  const range = systemRange(token.actor);
  if (limit === null) {
    if (!kept) return;
    const restored = restoredSight(kept, range);
    await token.update({
      ...restored,
      detectionModes: replaced(restored.detectionModes),
      ...withoutFlag(),
    });
    return;
  }
  const original = kept ?? snapshot(token._source, range);
  const update = limitedSight(original, limit);
  if (flag?.limit === limit && sameSight(token._source, update)) return;
  await token.update({ ...update, [`flags.${MODULE_ID}.${VISION_FLAG}`]: { original, limit } });
}

/** L'une après l'autre : deux changements rapprochés ne se croisent pas. */
let queue: Promise<void> = Promise.resolve();
function queued(task: () => Promise<void>): void {
  queue = queue.then(task).catch((error: unknown) => logError('disoriented vision', error));
}

function syncActor(actor: ActorDocument | null): void {
  if (!actor || !isActiveGM()) return;
  queued(async () => {
    for (const scene of scenes()) {
      for (const token of scene.tokens) {
        if (token.actor === actor) await syncToken(token, limitOf(token.actor));
      }
    }
  });
}

function syncAll(): void {
  if (!isActiveGM()) return;
  queued(async () => {
    for (const scene of scenes()) {
      for (const token of scene.tokens) {
        if (token.actor) await syncToken(token, limitOf(token.actor));
      }
    }
  });
}

/* ---- Chez le joueur ---- */

interface Placeable {
  document: SightToken;
  x: number;
  y: number;
  w: number;
  h: number;
  destroyed: boolean;
  hasSight: boolean;
  layer: { controlled: Placeable[] };
  initializeSources(): void;
}

interface Sprite {
  destroyed: boolean;
  tint: number;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  destroy(): void;
}

interface Stage {
  ready: boolean;
  scene: SightScene | null;
  tokens: { placeables: Placeable[]; controlled: Placeable[] };
  visibility: { destroyed: boolean; addChild(sprite: Sprite): void } | null;
  dimensions: { width: number; height: number };
  perception: { update(flags: object): void };
}

const stage = () => canvas as unknown as Stage | undefined;

/** Seuls les jetons réduits du joueur donnent la vue. */
let restricted = false;
/** `tokenVision` de la scène affichée est remplacée, en mémoire. */
let forced: { scene: SightScene; real: boolean } | null = null;
let dimming: Sprite | null = null;
const footprints = new Map<Placeable, Sprite>();

const isReduced = (token: SightToken | undefined) => !!token?.isOwner && !!flagOf(token);

/** Le joueur a un jeton réduit sur la scène affichée, et n'a pas sélectionné un autre de ses jetons. */
function needsRestriction(): boolean {
  const scene = stage()?.scene;
  if (!scene || game.user!.isGM || !applies()) return false;
  if (![...scene.tokens].some(isReduced)) return false;
  return !stage()!.tokens.controlled.some(
    ({ document }) => document.isOwner && !isReduced(document),
  );
}

/** Tant que la vue est réduite, un jeton allié observé, ou non réduit, n'est pas une source de vision. */
function wrapVisionSource(): void {
  const prototype = (
    CONFIG.Token as unknown as { objectClass: { prototype: Record<string, () => boolean> } }
  ).objectClass.prototype;
  const original = prototype._isVisionSource!;
  prototype._isVisionSource = function (this: Placeable) {
    const result = original.call(this);
    if (!restricted) return result;
    if (!isReduced(this.document)) return false;
    if (result) return true;
    // Foundry l'écarte quand un allié observé est sélectionné : le jeton réduit garde alors la vue.
    if (!this.hasSight || this.document.hidden) return false;
    return !this.layer.controlled.some(({ document }) => isReduced(document));
  };
}

/**
 * Tant que la vue est réduite, les autres jetons du joueur, hors du rayon, restent dessinés et cliquables : il n'aurait
 * plus moyen de les reprendre.
 */
function wrapVisibility(): void {
  const prototype = (CONFIG.Token as unknown as { objectClass: { prototype: object } }).objectClass
    .prototype;
  let owner: object | null = prototype;
  let descriptor: PropertyDescriptor | undefined;
  while (owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, 'isVisible'))) {
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  const original = descriptor!.get!;
  Object.defineProperty(prototype, 'isVisible', {
    configurable: true,
    get(this: Placeable): boolean {
      // Appelé dans tous les cas : Foundry y remet aussi à zéro le filtre de détection.
      const visible = original.call(this) as boolean;
      return visible || (restricted && this.document.isOwner && !this.document.hidden);
    },
  });
}

/** Remplace `tokenVision` de la scène affichée, en mémoire de ce client seulement. */
function forceVision(scene: SightScene | null, on: boolean): void {
  if (on === !!forced) return;
  if (on && scene) {
    const state = { scene, real: !!scene.tokenVision };
    Object.defineProperty(scene, 'tokenVision', {
      configurable: true,
      enumerable: true,
      get: () => true,
      // Une mise à jour de la scène écrit la vraie valeur, pas la valeur forcée.
      set: (value: boolean) => {
        state.real = !!value;
      },
    });
    forced = state;
  } else if (forced) {
    Object.defineProperty(forced.scene, 'tokenVision', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: forced.real,
    });
    forced = null;
  }
}

/**
 * Un aplat rouge sur le groupe de visibilité, que le filtre de brouillard lit comme « exploré » : ce qui est dessous
 * se voit grisé. En mémoire de ce client, rien n'entre dans le brouillard enregistré.
 */
function explored(name: string): Sprite | null {
  const visibility = stage()?.visibility;
  if (!visibility || visibility.destroyed) return null;
  const pixi = PIXI as unknown as {
    Sprite: new (texture: unknown) => Sprite;
    Texture: { WHITE: unknown };
  };
  const sprite = new pixi.Sprite(pixi.Texture.WHITE);
  sprite.tint = 0xff0000;
  sprite.name = `${MODULE_ID}.${name}`;
  visibility.addChild(sprite);
  return sprite;
}

/** Hors du rayon, la carte en grisé, comme un terrain exploré, plutôt qu'en noir. */
function applyDimming(on: boolean): void {
  if (dimming && !dimming.destroyed) dimming.destroy();
  dimming = on ? explored('dimming') : null;
  if (!dimming) return;
  dimming.width = stage()!.dimensions.width;
  dimming.height = stage()!.dimensions.height;
}

/** Un autre jeton du joueur, qu'il doit voir bien qu'il ne lui donne plus la vue. */
const isLeftOut = (token: Placeable) =>
  restricted && token.document.isOwner && !token.document.hidden && !isReduced(token.document);

/** L'emprise de ce jeton, et elle seule, est découverte : dans une scène avec vision, il serait sous le noir. */
function applyFootprint(token: Placeable): void {
  let sprite = footprints.get(token);
  if (sprite?.destroyed) sprite = undefined;
  if (token.destroyed || !isLeftOut(token)) {
    sprite?.destroy();
    footprints.delete(token);
    return;
  }
  sprite ??= explored('footprint') ?? undefined;
  if (!sprite) return;
  footprints.set(token, sprite);
  Object.assign(sprite, { x: token.x, y: token.y, width: token.w, height: token.h });
}

function applyFootprints(): void {
  for (const token of new Set([...footprints.keys(), ...(stage()?.tokens.placeables ?? [])])) {
    applyFootprint(token);
  }
}

function refreshPlayerVision(): void {
  const view = stage();
  if (!view?.scene || !view.ready) return;
  const restrict = needsRestriction();
  const realVision = forced ? forced.real : !!view.scene.tokenVision;
  const force = restrict && !realVision;
  if (restrict === restricted && force === !!forced) return;
  restricted = restrict;
  if (force !== !!forced) {
    forceVision(view.scene, force);
    applyDimming(force);
  }
  // Les sources de vision se recalculent pour les nouvelles valeurs.
  for (const token of view.tokens.placeables) token.initializeSources();
  applyFootprints();
  view.perception.update({ refreshVision: true, refreshLighting: true, refreshOcclusion: true });
}

/** Le canevas se vide (autre scène, ou la même redessinée) : la scène reprend sa propre valeur. */
function releasePlayerVision(): void {
  forceVision(null, false);
  applyDimming(false);
  restricted = false;
  applyFootprints();
}

interface Change {
  system?: { attributes?: unknown; senses?: unknown };
  flags?: Record<string, unknown>;
}

/** À brancher au `ready`. */
export function watchVision(): void {
  const { on } = hooks();
  const guarded =
    <A extends unknown[]>(task: (...args: A) => void) =>
    (...args: A) => {
      try {
        task(...args);
      } catch (error) {
        logError('disoriented vision', error);
      }
    };
  const onEffect = guarded((effect: EffectDocument) => {
    if (effect.statuses.has(STATUS)) syncActor(affectedActor(effect));
  });
  on('createActiveEffect', onEffect);
  on('deleteActiveEffect', onEffect);
  // Un effet qui perd l'état ne le porte plus quand le hook part.
  on(
    'updateActiveEffect',
    guarded((effect: EffectDocument, change: object) => {
      if (effect.statuses.has(STATUS) || 'statuses' in change) syncActor(affectedActor(effect));
    }),
  );
  // Awareness, bonus ou réglage des sens modifiés pendant l'état.
  on(
    'updateActor',
    guarded((actor: ActorDocument, change: Change) => {
      if (change.system?.attributes || change.system?.senses) syncActor(actor);
    }),
  );
  // Un jeton posé alors que le personnage est déjà Disoriented.
  on(
    'createToken',
    guarded((token: SightToken) => {
      if (isActiveGM() && token.actor) queued(() => syncToken(token, limitOf(token.actor)));
      refreshPlayerVision();
    }),
  );
  // La règle change de mode : tous les jetons suivent.
  for (const hook of ['createSetting', 'updateSetting']) {
    on(
      hook,
      guarded(({ key }: { key: string }) => {
        if (key !== AUTOMATION_KEY) return;
        syncAll();
        refreshPlayerVision();
      }),
    );
  }

  wrapVisionSource();
  wrapVisibility();
  on('canvasTearDown', guarded(releasePlayerVision));
  for (const hook of ['canvasReady', 'controlToken', 'deleteToken']) {
    on(hook, guarded(refreshPlayerVision));
  }
  // Un jeton posé, déplacé ou caché pendant que la vue est réduite.
  on('refreshToken', guarded(applyFootprint));
  on('destroyToken', guarded(applyFootprint));
  on(
    'updateToken',
    guarded((_token: SightToken, change: Change) => {
      if (change.flags?.[MODULE_ID]) refreshPlayerVision();
    }),
  );
  on(
    'updateScene',
    guarded((scene: SightScene, change: object) => {
      if (scene.id === stage()?.scene?.id && 'tokenVision' in change) refreshPlayerVision();
    }),
  );
  syncAll();
  guarded(refreshPlayerVision)();
}
