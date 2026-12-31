// Les tuiles de scène que le socle marque : l'image d'une illusion simple. Lire et créer. Une tuile n'arrête ni la vue, ni
// la lumière, ni les déplacements, et un joueur ne peut pas la sélectionner : ici, c'est voulu.
import type { TileFlags } from '../../api/types';
import { MODULE_ID } from '../../constants';
import type { Box } from '../../positions/geometry';
import { generation, resolve } from '../environment';

export interface TileScene {
  id: string;
  grid: { size: number; distance: number };
  tiles: Iterable<TileDocument>;
  createEmbeddedDocuments(type: 'Tile', data: object[]): Promise<TileDocument[]>;
}

export interface TileDocument {
  documentName: 'Tile';
  uuid: string;
  parent: TileScene | null;
  flags: Record<string, TileFlags | undefined>;
  x: number;
  y: number;
  width: number;
  height: number;
  elevation: number;
  sort: number;
  texture: { anchorX: number; anchorY: number };
  delete(): Promise<unknown>;
}

/** Ce que l'auteur a choisi et placé : il voyage jusqu'au MJ. En pixels de la scène, depuis le coin haut gauche. */
export interface Picture {
  scene: string;
  src: string;
  /** Le nom de ce que l'on voit, pour l'auteur : jamais écrit sur la tuile. */
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  elevation: number;
  /** Foundry 14. */
  level?: string;
}

export const tileAt = (uuid: string | null | undefined): TileDocument | null => {
  const found = uuid ? (resolve(uuid) as unknown as TileDocument | null) : null;
  return found?.documentName === 'Tile' ? found : null;
};

export const tileInfusion = (tile: TileDocument): string | undefined =>
  tile.flags[MODULE_ID]?.infusion;

/** En Foundry 14, une tuile est placée par son point d'ancrage ; en Foundry 13, par son coin. */
const anchored = () => generation() >= 14;

/** La tuile comme une boîte en cases, pour les distances. */
export function tileBox(tile: TileDocument): Box {
  const { size, distance } = tile.parent!.grid;
  const { x, y, width, height, elevation, texture } = tile;
  const [left, top] = anchored()
    ? [x - texture.anchorX * width, y - texture.anchorY * height]
    : [x, y];
  return {
    x: left / size,
    y: top / size,
    z: elevation / distance,
    width: width / size,
    height: height / size,
    tall: 1,
  };
}

/** Au-dessus des autres tuiles, sous les jetons, sans rien qui dise ce qu'elle est. `null` : pas de scène. */
export async function createTile(picture: Picture, infusion: string): Promise<TileDocument | null> {
  const { src, width, height, elevation, level } = picture;
  const scene = (
    game.scenes as unknown as { get(id: string): TileScene | undefined } | undefined
  )?.get(picture.scene);
  if (!scene || !src || !(width >= 1) || !(height >= 1)) return null;
  const middle = anchored() ? 0.5 : 0;
  const [made] = await scene.createEmbeddedDocuments('Tile', [
    {
      texture: { src },
      x: Math.round(picture.x + middle * width),
      y: Math.round(picture.y + middle * height),
      width: Math.round(width),
      height: Math.round(height),
      elevation,
      sort: Math.max(0, ...[...scene.tiles].map(({ sort }) => sort + 1)),
      ...(level ? { levels: [level] } : {}),
      flags: { [MODULE_ID]: { infusion } satisfies TileFlags },
    },
  ]);
  return made ?? null;
}
