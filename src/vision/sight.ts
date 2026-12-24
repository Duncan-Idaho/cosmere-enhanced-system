// Vision d'un Disoriented, sans Foundry : la vue de ses jetons est bornée au rayon de ses sens. Les valeurs d'origine
// du jeton sont gardées pour être remises quand l'état finit.

/** Un mode de détection du jeton. Foundry 13 les range en liste (avec `id`), Foundry 14 en objet, par identifiant. */
export interface Mode {
  id?: string;
  enabled?: boolean;
  range?: number | null;
}
export type Modes = Mode[] | Record<string, Mode>;

export interface TokenSight {
  sight?: { enabled?: boolean; range?: number | null };
  detectionModes?: Modes;
}

/** Ce que le jeton avait avant la réduction. */
export interface Original {
  /** La portée était celle que le système donne au jeton : elle le redevient, même si les sens ont changé depuis. */
  followsSenses?: true;
  sightEnabled: boolean;
  sightRange: number | null;
  detectionModes: Modes;
}

/** Au-delà : sens non limités (le système donne alors le plus grand entier). */
export const UNLIMITED = 1_000_000;

/** Le rayon à imposer, ou `null` si les sens ne limitent rien. */
export function sensesLimit(
  senses: { range?: number | { value?: number }; obscuredAffected?: boolean } | undefined,
): number | null {
  if (!senses || senses.obscuredAffected === false) return null;
  const range = typeof senses.range === 'object' ? senses.range.value : senses.range;
  return typeof range === 'number' && range >= 0 && range < UNLIMITED ? range : null;
}

const bound = (value: number | null | undefined, limit: number) =>
  value === null || value === undefined ? limit : Math.min(value, limit);

/**
 * `systemRange` : la portée que le système donne au jeton quand il la règle lui-même (`undefined` sinon) ; une autre
 * portée a été choisie à la main et se garde telle quelle.
 */
export function snapshot(source: TokenSight, systemRange: number | null | undefined): Original {
  const range = source.sight?.range ?? null;
  return {
    ...(systemRange !== undefined && range === systemRange ? { followsSenses: true as const } : {}),
    sightEnabled: !!source.sight?.enabled,
    sightRange: range,
    detectionModes: structuredClone(source.detectionModes ?? []),
  };
}

/** Tous les modes bornés au rayon, perception de la lumière comprise : Foundry l'ajoute à l'exécution quand elle manque. */
export function limitedModes(modes: Modes, limit: number): Modes {
  const light = { enabled: true, range: limit };
  const limited = (mode: Mode) => ({ ...mode, range: bound(mode.range, limit) });
  if (Array.isArray(modes)) {
    const list = modes.map(limited);
    return list.some(({ id }) => id === 'lightPerception')
      ? list
      : [...list, { id: 'lightPerception', ...light }];
  }
  const record = Object.fromEntries(Object.entries(modes).map(([id, mode]) => [id, limited(mode)]));
  return { ...record, lightPerception: record.lightPerception ?? light };
}

export interface SightUpdate {
  'sight.enabled': boolean;
  'sight.range': number | null;
  detectionModes: Modes;
}

export function limitedSight(original: Original, limit: number): SightUpdate {
  return {
    'sight.enabled': true,
    'sight.range': original.followsSenses ? limit : bound(original.sightRange, limit),
    detectionModes: limitedModes(original.detectionModes, limit),
  };
}

export function restoredSight(
  original: Original,
  systemRange: number | null | undefined,
): SightUpdate {
  return {
    'sight.enabled': original.sightEnabled,
    'sight.range':
      original.followsSenses && systemRange !== undefined ? systemRange : original.sightRange,
    detectionModes: original.detectionModes,
  };
}

/** Des modes gardés en liste (Foundry 13), sous la forme de Foundry 14 : le monde a changé de génération entre-temps. */
export function asRecord(original: Original): Original {
  if (!Array.isArray(original.detectionModes)) return original;
  const modes = Object.fromEntries(original.detectionModes.map(({ id, ...mode }) => [id, mode]));
  return { ...original, detectionModes: modes };
}

const sorted = (modes: Modes | undefined) =>
  JSON.stringify(Object.entries(modes ?? {}).sort(([a], [b]) => a.localeCompare(b)));

/** Le jeton a-t-il déjà cette vision ? */
export function sameSight(source: TokenSight, update: SightUpdate): boolean {
  return (
    sorted(source.detectionModes) === sorted(update.detectionModes) &&
    source.sight?.range === update['sight.range'] &&
    source.sight?.enabled === update['sight.enabled']
  );
}
