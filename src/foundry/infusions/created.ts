// Le personnage et le jeton créés pour porter une infusion (docs/api.md, § 11) : les reconnaître, les créer, les supprimer.
// Un personnage par jeton, lié à lui ; seul un MJ peut les créer et les supprimer.
import type { ActorFlags, Infusion, TokenSpot } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { sturdiness } from '../../infusions/tokens';
import { resolve } from '../environment';
import type { ActorDocument, TokenDocument } from '../types';

export interface TokenScene {
  id: string;
  grid: { size: number; distance: number };
  tokens: Iterable<TokenDocument & { id: string }>;
  createEmbeddedDocuments(type: 'Token', data: object[], operation?: object): Promise<unknown[]>;
  deleteEmbeddedDocuments(type: 'Token', ids: string[], operation?: object): Promise<unknown[]>;
}

/** L'infusion pour laquelle ce personnage a été créé. */
export const createdFor = (actor: ActorDocument): string | undefined =>
  (actor.flags[MODULE_ID] as ActorFlags | undefined)?.infusion;

/** L'infusion vit sur un jeton créé pour elle. */
export const hasToken = ({ madeCarrier, carrier }: Infusion): boolean =>
  !!madeCarrier && carrier.type === 'actor';

const scenes = () => [...(game.scenes as unknown as Iterable<TokenScene>)];

/** Tous les jetons de ce personnage, scène par scène. */
export const tokensOf = (actorId: string): { scene: TokenScene; id: string }[] =>
  scenes().flatMap((scene) =>
    [...scene.tokens].filter((token) => token.actorId === actorId).map(({ id }) => ({ scene, id })),
  );

export async function removeTokens(actorId: string): Promise<void> {
  for (const scene of new Set(tokensOf(actorId).map((each) => each.scene))) {
    const ids = [...scene.tokens].filter((token) => token.actorId === actorId).map(({ id }) => id);
    await scene.deleteEmbeddedDocuments('Token', ids);
  }
}

/** Les jetons d'abord : supprimer le personnage les laisserait sur la carte. */
export async function removeCreated(actor: ActorDocument, operation: object = {}): Promise<void> {
  if (!actor.id || !createdFor(actor)) return;
  await removeTokens(actor.id);
  await (actor as ActorDocument & { delete(operation: object): Promise<unknown> }).delete(
    operation,
  );
}

/** Ce que l'on voit du modèle, sans rien de ce qu'il est. */
const LOOK = [
  'displayName',
  'displayBars',
  'bar1',
  'bar2',
  'disposition',
  'texture',
  'ring',
  'light',
  'shape',
  'rotation',
  'lockRotation',
  'alpha',
  'occludable',
  'turnMarker',
] as const;

/**
 * La même image que le modèle : le même jeton. Une autre, ou pas de modèle : rien de lui, et la disposition de l'auteur
 * (décision de l'humain, #132).
 */
function lookOf(
  like: TokenSpot['like'],
  img: string,
  disposition: number | undefined,
): Record<string, unknown> {
  const uuid = typeof like === 'string' ? like : like?.uuid;
  const model = uuid
    ? (resolve(uuid) as unknown as (TokenDocument & { toObject(): Record<string, unknown> }) | null)
    : null;
  const data = model?.documentName === 'Token' ? model.toObject() : null;
  if ((data?.texture as { src?: string } | undefined)?.src !== img) {
    return { texture: { src: img }, ...(disposition === undefined ? {} : { disposition }) };
  }
  return Object.fromEntries(LOOK.flatMap((key) => (key in data! ? [[key, data![key]]] : [])));
}

/** Ceux qui possèdent l'auteur possèdent le jeton, et eux seuls. */
function ownersOf(author: ActorDocument): Record<string, number> {
  const { OWNER } = (CONST as unknown as { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: number } })
    .DOCUMENT_OWNERSHIP_LEVELS;
  const { ownership } = author as unknown as { ownership?: Record<string, number> };
  const owned = Object.entries(ownership ?? {}).filter(([, level]) => level === OWNER);
  return { default: 0, ...Object.fromEntries(owned) };
}

function surgeOf(author: ActorDocument, id: string): { rank: number; mod: number } {
  const { rank = 0, mod } = author.system.skills?.[id] ?? {};
  return { rank, mod: (typeof mod === 'object' ? mod.value : mod) ?? 0 };
}

interface Making {
  author: ActorDocument;
  /** L'effet de l'infusion : il naît avec le personnage. */
  effect: object;
  /** L'infusion. */
  id: string;
  solid: string | undefined;
}

/** Rend l'UUID de l'effet ; `null` : pas de scène, ou une écriture refusée. */
export async function createCarrier(
  spot: TokenSpot,
  { author, effect, id, solid }: Making,
  operation: object,
): Promise<string | null> {
  const scene = scenes().find((each) => each.id === spot.scene);
  if (!scene || !game.user!.isGM) return null;
  const { health, defense } = sturdiness(solid ? surgeOf(author, solid) : null);
  const fixed = (value: number) => ({ override: value, useOverride: true });
  const name = spot.name.trim();
  const texture = { src: spot.img };
  const actor = (await Actor.create(
    {
      name,
      type: 'adversary',
      img: spot.img,
      ownership: ownersOf(author),
      effects: [effect],
      system: {
        resources: { hea: { value: health, max: fixed(health) } },
        defenses: { phy: fixed(defense), cog: fixed(defense), spi: fixed(defense) },
      },
      prototypeToken: { name, actorLink: true, texture },
      flags: { [MODULE_ID]: { infusion: id } satisfies ActorFlags },
    } as never,
    operation as never,
  )) as unknown as ActorDocument | undefined;
  if (!actor) return null;
  // À la hauteur et à l'étage de l'auteur, comme une zone.
  const beside = [...scene.tokens].find((token) => token.actor?.uuid === author.uuid) as
    (TokenDocument & { level?: string; disposition?: number }) | undefined;
  const side = spot.size / scene.grid.distance;
  const made = await scene.createEmbeddedDocuments(
    'Token',
    [
      {
        ...lookOf(spot.like, spot.img, beside?.disposition),
        name,
        actorId: actor.id,
        actorLink: true,
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        width: side,
        height: side,
        elevation: beside?._source?.elevation ?? beside?.elevation ?? 0,
        ...(beside?.level ? { level: beside.level } : {}),
        // Il n'a pas de sens à lui.
        sight: { enabled: false },
      },
    ],
    { [MODULE_ID]: { created: true } },
  );
  if (!made.length) {
    await removeCreated(actor);
    return null;
  }
  return [...actor.effects][0]?.uuid ?? null;
}
