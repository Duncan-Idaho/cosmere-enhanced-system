// La vitesse telle qu'elle est enregistrée, sans les états ni les effets : fonctions pures.

/** Une vitesse du système, dans les données préparées. */
export interface PreparedRate {
  readonly value: number;
  derived: number;
  override?: number | null;
  useOverride: boolean;
  bonus: number;
}

export interface EnteredRate {
  derived: number;
  override: number;
  bonus: number;
}

/**
 * Ce que la fenêtre « vitesse » peut enregistrer sans rien figer : la base d'avant les états (`system`, la vitesse
 * qu'avait le système, bonus compris) et le seul bonus enregistré, sans celui des effets.
 */
export function enteredRate(
  rate: PreparedRate,
  stored: { override?: number | null; bonus?: number | null } | undefined,
  system: number,
): EnteredRate {
  const base = system - rate.bonus;
  return {
    derived: rate.useOverride ? rate.derived : base,
    override: stored?.override ?? base,
    bonus: stored?.bonus ?? 0,
  };
}

/** La vitesse sans les états ni les effets. */
export const plainSpeed = (rate: PreparedRate, entered: EnteredRate): number =>
  (rate.useOverride ? entered.override : entered.derived) + entered.bonus;

/** Une copie détachée du personnage, avec les accesseurs du système (`value`, `base`, `mode`). */
export const detached = <R extends PreparedRate>(rate: R, entered: EnteredRate): R =>
  Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(rate)) as R, entered);
