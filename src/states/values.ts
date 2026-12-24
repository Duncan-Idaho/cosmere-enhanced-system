// La valeur des états qui en ont une (Afflicted, Enhanced, Diminished, Depleted) : dans l'effet, et dans son nom.
import type { StateValue, StateValues, StatusId } from '../api/types';

export type ValuedStatusId = keyof StateValues;

export const VALUED = ['afflicted', 'enhanced', 'diminished', 'depleted'] as const;

export const isValued = (status: StatusId): status is ValuedStatusId =>
  (VALUED as readonly string[]).includes(status);

/** Les attributs et les types de dégâts du système : identifiant → libellé traduit. */
export interface Vocabulary {
  attributes: Record<string, string>;
  damageTypes: Record<string, string>;
}

/** Ce qui, dans un effet, dit la valeur. */
export interface ValueCarrier {
  name: string;
  /** Le drapeau `value`. */
  flag: unknown;
  changes: Iterable<{ key: string; value: unknown }>;
}

/** Ce que l'état à valeur écrit dans son effet. */
export interface ValueData {
  /** Le texte entre crochets du nom. */
  bracket: string;
  flag?: StateValues['afflicted'] | StateValues['depleted'];
  /** Le changement d'attribut d'Enhanced et de Diminished. */
  change?: { key: string; value: number };
}

/** La valeur d'un état posé sans elle (à la main, par la palette du jeton). */
const EMPTY: StateValues = {
  afflicted: { formula: '', damageType: '' },
  enhanced: { attribute: '', amount: 0 },
  diminished: { attribute: '', amount: 0 },
  depleted: { power: '' },
};

/** `null` : valeur absente ou invalide. */
export function buildValue(
  status: ValuedStatusId,
  value: unknown,
  { attributes, damageTypes }: Vocabulary,
): ValueData | null {
  if (!value || typeof value !== 'object') return null;
  if (status === 'afflicted') {
    const given = value as Partial<StateValues['afflicted']>;
    const formula = String(given.formula ?? '').replace(/\s+/g, '');
    const damageType = given.damageType ?? '';
    if (!formula || !Object.hasOwn(damageTypes, damageType)) return null;
    return { bracket: `${formula} ${damageType}`, flag: { formula, damageType } };
  }
  if (status === 'depleted') {
    const power = String((value as Partial<StateValues['depleted']>).power ?? '')
      .replace(/[[\]]/g, '')
      .trim();
    return power ? { bracket: power, flag: { power } } : null;
  }
  const { attribute = '', amount } = value as Partial<StateValues['enhanced']>;
  if (!Number.isInteger(amount) || amount! <= 0 || !Object.hasOwn(attributes, attribute)) {
    return null;
  }
  const plus = status === 'enhanced';
  return {
    bracket: `${plus ? '+' : '−'}${amount} ${attributes[attribute]}`,
    change: { key: `system.attributes.${attribute}.bonus`, value: plus ? amount! : -amount! },
  };
}

const keyOf = (labels: Record<string, string>, text: string): string | undefined => {
  const wanted = text.trim().toLowerCase();
  return Object.keys(labels).find(
    (key) => key.toLowerCase() === wanted || labels[key]!.toLowerCase() === wanted,
  );
};

/** Le repli : le nom d'un effet écrit à la main, `Afflicted [1d4 vital]`. */
function fromName(status: ValuedStatusId, name: string, vocabulary: Vocabulary): unknown {
  const text = /\[([^\]]+)\]/.exec(name)?.[1]?.trim();
  if (!text) return null;
  if (status === 'depleted') return { power: text };
  if (status === 'afflicted') {
    const [, formula, type] = /^(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?|\d+)\s+(.+)$/i.exec(text) ?? [];
    const damageType = type && keyOf(vocabulary.damageTypes, type);
    return damageType ? { formula, damageType } : null;
  }
  const [, amount, label] = /^[+−-]?\s*(\d+)\s+(.+)$/.exec(text) ?? [];
  const attribute = label && keyOf(vocabulary.attributes, label);
  return attribute ? { attribute, amount: Number(amount) } : null;
}

/** La valeur d'un état ; `null` pour un état qui n'en a pas. */
export function readValue(
  status: StatusId,
  { name, flag, changes }: ValueCarrier,
  vocabulary: Vocabulary,
): StateValue {
  if (!isValued(status)) return null as StateValue;
  if (status === 'enhanced' || status === 'diminished') {
    for (const { key, value } of changes) {
      const attribute = /^system\.attributes\.([^.]+)\.bonus$/.exec(key ?? '')?.[1];
      const amount = Number(value) * (status === 'enhanced' ? 1 : -1);
      if (attribute && amount > 0) return { attribute, amount };
    }
  } else if (buildValue(status, flag, vocabulary)) return flag as StateValue;
  const written = fromName(status, name, vocabulary);
  return (buildValue(status, written, vocabulary) ? written : { ...EMPTY[status] }) as StateValue;
}
