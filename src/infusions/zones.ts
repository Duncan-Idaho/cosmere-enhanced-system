// La zone d'une infusion posée sur un lieu (docs/api.md, § 11), sans Foundry : sa taille, qui y entre, ce qu'il en reste.
import type { EffectApplication, InfusionRule } from '../api/types';

/** Le côté, en pieds, de ce qu'une surge touche, du rang 1 au rang 5. */
const SURGE_SIZES = [2.5, 5, 10, 15, 20] as const;

export const surgeSize = (ranks: number): number =>
  SURGE_SIZES[Math.min(Math.max(Math.trunc(ranks) || 1, 1), SURGE_SIZES.length) - 1]!;

/** Le côté de la zone, en pieds : celui que dit l'action, sinon la taille de la surge aux rangs de l'auteur. */
export const zoneSide = (zone: InfusionRule['zone'], ranks: number): number =>
  (zone?.feet ?? surgeSize(ranks)) * (zone?.scale ?? 1);

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isSize = (value: unknown) =>
  value === undefined || (typeof value === 'number' && Number.isFinite(value) && value > 0);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

export const isZoneRule = (value: unknown): value is NonNullable<InfusionRule['zone']> =>
  isObject(value) && isSize(value.feet) && isSize(value.scale);

export const isEnterTest = (value: unknown): value is NonNullable<EffectApplication['test']> =>
  isObject(value) && isText(value.skill) && isText(value.versus);

/** Les régions où le jeton vient d'entrer. */
export const enteredRegions = (before: readonly string[], after: readonly string[]): string[] =>
  after.filter((id) => !before.includes(id));

export interface RegionState {
  /** L'UUID de la région. */
  uuid: string;
  /** Son drapeau `infusion`. */
  infusion?: string;
  /** La zone que nomme cette infusion ; `null` : l'infusion n'existe plus. */
  zone: string | null | undefined;
  /** Elle attend une pose qui n'est pas encore réglée. */
  awaited: boolean;
}

/**
 * Ce qu'il faut faire d'une région marquée par le socle : `keep`, ou `remove` quand son infusion n'est plus, en désigne une
 * autre (la copie d'une scène), ou que sa pose n'a pas eu lieu.
 */
export const regionFate = ({ uuid, infusion, zone, awaited }: RegionState): 'keep' | 'remove' =>
  (infusion ? zone === uuid : awaited) ? 'keep' : 'remove';

export interface Entrant {
  /** UUID du personnage du jeton ; `null` : un jeton sans personnage. */
  actor: string | null;
  /** Il porte déjà un effet venu de cette infusion. */
  held: boolean;
  /** Immunisé à l'un des états de l'effet. */
  immune: boolean;
}

/** L'effet d'une zone se pose-t-il à ce jeton ? Jamais à l'auteur, ni deux fois. */
export const catches = (author: string, { actor, held, immune }: Entrant): boolean =>
  !!actor && actor !== author && !held && !immune;
