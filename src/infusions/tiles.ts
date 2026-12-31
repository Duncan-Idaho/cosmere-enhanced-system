// La tuile d'une illusion simple (docs/api.md, § 11), sans Foundry : ce que dit l'action, la taille permise, le coin.
import type { InfusionRule } from '../api/types';

export const isTileRule = (value: unknown): value is NonNullable<InfusionRule['tile']> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { img } = value as { img?: unknown };
  return img === undefined || (typeof img === 'string' && img !== '');
};

/** Le côté proposé d'abord, en pieds : une case de 5 pieds, si la surge va jusque-là. */
export const usualSide = (most: number): number => Math.min(5, most);

/** Un côté saisi, en pieds : illisible, le côté proposé ; jamais plus que la surge ne permet. */
export const sideWithin = (value: number, most: number): number =>
  Number.isFinite(value) && value > 0 ? Math.min(value, most) : usualSide(most);

/** La demi-case la plus proche, en pixels. */
export const toHalf = (value: number, size: number): number =>
  Math.round(value / (size / 2)) * (size / 2);

/** Le nom d'un fichier choisi, lisible : `objets/Vieux_tonneau.webp` donne `Vieux tonneau`. */
export function fileLabel(src: string): string {
  const file = src.split(/[?#]/)[0]!.split('/').pop() ?? '';
  let name = file;
  try {
    name = decodeURIComponent(file);
  } catch {
    // Un `%` seul : le nom reste tel quel.
  }
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}
