// Les régions de scène de Foundry 14 que le socle marque : la zone d'une infusion posée sur un lieu, ou son repère d'une
// case. Lire, placer, relier. Rien ici en Foundry 13 : il n'a pas ces régions.
import type { InfusionRule, RegionFlags } from '../../api/types';
import { MODULE_ID } from '../../constants';
import type { Box } from '../../positions/geometry';
import { zoneSide } from '../../infusions/zones';
import { generation, resolve, translate } from '../environment';
import type { ActorDocument, TokenDocument } from '../types';

export interface ZoneToken extends TokenDocument {
  id: string;
  testInsideRegion(region: RegionDocument): boolean;
  stopMovement(): unknown;
  _source: TokenDocument['_source'] & { _regions?: string[] };
}

export interface ZoneScene {
  id: string;
  grid: { size: number; distance: number };
  dimensions: { distancePixels: number };
  tokens: Iterable<ZoneToken>;
  regions: Iterable<RegionDocument> & { get(id: string): RegionDocument | undefined };
}

export interface RegionDocument {
  documentName: 'Region';
  id: string;
  uuid: string;
  name: string;
  isOwner: boolean;
  parent: ZoneScene | null;
  flags: Record<string, RegionFlags | undefined>;
  behaviors: { size: number };
  bounds: { x: number; y: number; width: number; height: number };
  elevation: { bottom: number | null; top: number | null };
  update(data: object, operation?: object): Promise<unknown>;
  delete(operation?: object): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[]): Promise<unknown[]>;
}

/** Les zones n'existent qu'à partir de Foundry 14. */
export const hasZones = (): boolean => generation() >= 14;

export const regionAt = (uuid: string | null | undefined): RegionDocument | null => {
  const found = uuid ? (resolve(uuid) as unknown as RegionDocument | null) : null;
  return found?.documentName === 'Region' ? found : null;
};

export const zoneFlags = (region: RegionDocument): RegionFlags => region.flags[MODULE_ID] ?? {};

/** Les jetons qui sont dans la région, relus : la liste que tient Foundry suit avec un temps de retard. */
export const tokensIn = (region: RegionDocument): ZoneToken[] =>
  [...(region.parent?.tokens ?? [])].filter((token) => token.testInsideRegion(region));

/** La région comme une boîte en cases, pour les distances. */
export function regionBox(region: RegionDocument): Box {
  const { size, distance } = region.parent!.grid;
  const { x, y, width, height } = region.bounds;
  return {
    x: x / size,
    y: y / size,
    z: (region.elevation.bottom ?? 0) / distance,
    width: width / size,
    height: height / size,
    tall: 1,
  };
}

interface Canvas {
  ready: boolean;
  scene: ZoneScene | null;
  level?: { id: string };
  regions: { placeRegion(data: object, options?: object): Promise<RegionDocument | null> };
}

const canvasNow = () => canvas as unknown as Canvas;

/** Le jeton de l'auteur sur la scène affichée. */
function tokenOn(scene: ZoneScene, author: ActorDocument): TokenDocument | null {
  return [...scene.tokens].find((token) => token.actor?.uuid === author.uuid) ?? null;
}

export interface Placing {
  name: string;
  author: ActorDocument;
  /** Le côté en pieds ; absent : une case, le repère. */
  feet?: number;
  /** La pose qui attend cette région. */
  request?: string;
}

/**
 * L'auteur place la région à la souris : elle suit le curseur, un clic la pose, Échap y renonce. `null` : pas de carte, pas
 * de jeton de l'auteur sur la scène, ou renoncé. La case « Hidden » couperait la région : la zone d'un PNJ est seulement
 * réservée au regard du MJ.
 */
export async function placeRegion({
  name,
  author,
  feet,
  request,
}: Placing): Promise<RegionDocument | null> {
  const { ready, scene, level, regions } = canvasNow();
  if (!hasZones() || !ready || !scene) return null;
  const token = tokenOn(scene, author);
  if (!token) return null;
  const side = (feet ?? scene.grid.distance) * scene.dimensions.distancePixels;
  const { REGION_VISIBILITY, DOCUMENT_OWNERSHIP_LEVELS } = CONST as unknown as {
    REGION_VISIBILITY: { GAMEMASTER: number; ALWAYS: number };
    DOCUMENT_OWNERSHIP_LEVELS: { OWNER: number };
  };
  const elevation = token._source?.elevation ?? token.elevation;
  const user = game.user as unknown as { id: string; color: { css?: string } | string };
  ui.notifications!.info(translate('CES.Infusions.Zone.Place', { name }));
  try {
    return await regions.placeRegion(
      {
        name,
        color: typeof user.color === 'string' ? user.color : user.color?.css,
        shapes: [
          { type: 'rectangle', x: 0, y: 0, width: side, height: side, anchorX: 0.5, anchorY: 0.5 },
        ],
        // À la hauteur de l'auteur : un jeton au-dessus n'y est pas.
        elevation: { bottom: elevation, top: elevation },
        ...(level ? { levels: [level.id] } : {}),
        visibility: author.hasPlayerOwner ? REGION_VISIBILITY.ALWAYS : REGION_VISIBILITY.GAMEMASTER,
        ownership: { [user.id]: DOCUMENT_OWNERSHIP_LEVELS.OWNER },
        flags: {
          [MODULE_ID]: (request
            ? { pending: { request, author: author.uuid } }
            : {}) satisfies RegionFlags,
        },
      },
      { allowRotation: false },
    );
  } catch (error) {
    // Un autre placement a pris la place de celui-ci.
    console.warn(`${MODULE_ID} | zone placement`, error);
    return null;
  }
}

/** Le côté de la zone que pose cette action, aux rangs de l'auteur. */
export const sideFor = (rule: InfusionRule, ranks: (skill: string) => number): number =>
  zoneSide(rule.zone, ranks(rule.surge));
