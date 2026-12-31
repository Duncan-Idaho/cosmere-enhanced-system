// Le jeton que crée une infusion (docs/api.md, § 11), sans Foundry : ce que dit l'action, où il va, sa santé et ses défenses.
import type { InfusionRule, TokenSpot } from '../api/types';
import { fileLabel } from './tiles';

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const optional = (value: unknown) => value === undefined || isText(value);

export const isTokenRule = (value: unknown): value is NonNullable<InfusionRule['token']> =>
  isObject(value) && optional(value.img) && optional(value.solid);

export const isSpot = (value: unknown): value is TokenSpot =>
  isObject(value) &&
  [value.scene, value.name, value.img].every(isText) &&
  [value.x, value.y].every(Number.isFinite) &&
  Number.isFinite(value.size) &&
  (value.size as number) > 0;

export interface Sturdiness {
  health: number;
  defense: number;
}

/** Calculées une fois, à la création, d'après la surge de l'auteur ; `null` : une illusion de lumière n'a rien à briser. */
export const sturdiness = (surge: { rank: number; mod: number } | null): Sturdiness =>
  surge
    ? // Sans aucun rang, il aurait 0 santé et se briserait aussitôt.
      { health: 5 * Math.max(1, surge.rank), defense: Math.max(0, 10 + surge.mod) }
    : { health: 0, defense: 0 };

/** Le nom que propose la fenêtre : celui de l'image posée, un fichier choisi passant avant la liste. */
export const proposedName = (file: string, picked: string): string =>
  (file && fileLabel(file)) || picked;

/** Combien de jetons, de 1 à `most` ; illisible : un seul. */
export const countWithin = (value: number, most: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(1, Math.trunc(value)), most) : 1;

/** Le côté proposé d'abord, en pieds : celui du modèle, ou une case, au plus celui de la surge. */
export const figureSide = (model: number | null, most: number): number =>
  Math.min(model ?? 5, most);
