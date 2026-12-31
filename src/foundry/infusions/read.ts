// Lire les infusions, où qu'elles vivent : sur un personnage, un objet, un jeton non lié, une scène fermée.
import type { Infusion, InfusionData, PendingInfusion, Ref } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { readInfusionData } from '../../infusions/data';
import { actorOf, resolve } from '../environment';
import { holder } from '../read';
import type { ActorDocument, EffectDocument, ItemDocument, SceneDocument } from '../types';

export function readInfusion(effect: EffectDocument): Infusion | null {
  const data = readInfusionData(effect.flags?.[MODULE_ID]?.infusion);
  const { parent } = effect;
  if (!data || !parent) return null;
  const type = parent.documentName === 'Item' ? 'item' : 'actor';
  return {
    ...data,
    effect: effect.uuid,
    carrier: { type, uuid: parent.uuid, name: parent.name },
  };
}

export const infusionsIn = (effects: Iterable<EffectDocument> | undefined): Infusion[] =>
  [...(effects ?? [])].flatMap((effect) => readInfusion(effect) ?? []);

/** Les données seules, sans ce qui dit où elle vit. */
export function dataOf(infusion: Infusion): InfusionData {
  const data: Partial<Infusion> = structuredClone(infusion);
  delete data.effect;
  delete data.carrier;
  return data as InfusionData;
}

export const effectOf = (infusion: Pick<Infusion, 'effect'>): EffectDocument | null => {
  const found = resolve(infusion.effect) as unknown as EffectDocument | null;
  return (found as { documentName?: string } | null)?.documentName === 'ActiveEffect'
    ? found
    : null;
};

export const actorAt = (uuid: string): ActorDocument | null => {
  const found = resolve(uuid) as unknown as ActorDocument | null;
  return found?.documentName === 'Actor' ? found : null;
};

export const hostActor = (effect: EffectDocument): ActorDocument | null =>
  effect.parent?.documentName === 'Item' ? holder(effect.parent) : effect.parent;

const linksOf = (author: ActorDocument) =>
  (author.flags[MODULE_ID]?.infusions ?? {}) as Record<string, string>;

/** L'infusion de cet identifiant dans la liste de l'auteur, si elle vit toujours et est bien de lui. */
function listed(author: ActorDocument, id: string): Infusion | null {
  const uuid = linksOf(author)[id];
  const effect = typeof uuid === 'string' ? effectOf({ effect: uuid }) : null;
  const infusion = effect && readInfusion(effect);
  // Un jeton non lié hérite de la liste de son acteur : elle n'est pas la sienne.
  return infusion?.id === id && infusion.author === author.uuid ? infusion : null;
}

/** Cet effet est celui que la liste de l'auteur donne à l'infusion. */
const current = ({ id, author, effect }: Infusion): boolean => {
  const actor = actorAt(author);
  return !!actor && linksOf(actor)[id] === effect;
};

export const infusionsBy = (author: ActorDocument): Infusion[] =>
  Object.keys(linksOf(author)).flatMap((id) => listed(author, id) ?? []);

/** Les personnages du monde, puis ceux des jetons non liés de toutes les scènes. */
function* allActors(): Generator<ActorDocument> {
  yield* game.actors as unknown as Iterable<ActorDocument>;
  for (const { tokens } of game.scenes as unknown as Iterable<SceneDocument>) {
    for (const token of tokens) {
      if ((token as { actorLink?: boolean }).actorLink || !token.actor) continue;
      yield token.actor;
    }
  }
}

export const carriedBy = (actor: ActorDocument): Infusion[] => [
  ...infusionsIn(actor.effects),
  ...[...actor.items].flatMap(({ effects }) => infusionsIn(effects)),
];

/** Partout : seulement quand l'auteur n'est plus là pour en tenir la liste. */
function everywhere(wanted: (infusion: Infusion) => boolean): Infusion[] {
  const found = new Map<string, Infusion>();
  for (const actor of allActors()) {
    for (const infusion of carriedBy(actor)) {
      // Le personnage du monde passe avant les jetons non liés qui en héritent.
      if (wanted(infusion) && !found.has(infusion.id)) found.set(infusion.id, infusion);
    }
  }
  return [...found.values()];
}

export function findInfusion(id: string): Infusion | null {
  for (const actor of allActors()) {
    const infusion = listed(actor, id);
    if (infusion) return infusion;
  }
  return everywhere((infusion) => infusion.id === id)[0] ?? null;
}

/**
 * Toutes les infusions du monde. L'acteur d'un jeton non lié n'est lu que si ses propres données portent un effet ou un
 * objet : le lire le construit.
 */
export function allInfusions(): Infusion[] {
  interface Unlinked {
    actorLink: boolean;
    delta: { _source: { effects?: unknown[]; items?: unknown[] } } | null;
    actor: ActorDocument | null;
  }
  const own = [...(game.scenes as unknown as Iterable<{ tokens: Iterable<Unlinked> }>)].flatMap(
    ({ tokens }) =>
      [...tokens]
        .filter(
          ({ actorLink, delta }) =>
            !actorLink && (delta?._source.effects?.length || delta?._source.items?.length),
        )
        .flatMap(({ actor }) => actor ?? []),
  );
  const found = new Map<string, Infusion>();
  for (const actor of [...(game.actors as unknown as Iterable<ActorDocument>), ...own]) {
    for (const infusion of carriedBy(actor)) {
      // Pendant un déplacement, l'infusion a deux effets : celui que nomme la liste de l'auteur fait foi.
      if (!found.has(infusion.id) || current(infusion)) found.set(infusion.id, infusion);
    }
  }
  return [...found.values()];
}

/** Celle qui porte les points : d'une cible en plus, l'infusion d'origine ; `null` : disparue. */
export const originOf = (infusion: Infusion): Infusion | null =>
  infusion.parent ? findInfusion(infusion.parent) : infusion;

/** Les points dont elle vit ; `null` : l'auteur l'entretient, sans points. */
export const pointsOf = (infusion: Infusion): number | null => originOf(infusion)?.points ?? null;

/** Les cibles en plus d'une infusion. */
export const childrenOf = ({ id, author }: Pick<Infusion, 'id' | 'author'>): Infusion[] => {
  const wanted = ({ parent }: Infusion) => parent === id;
  const actor = actorAt(author);
  return actor ? infusionsBy(actor).filter(wanted) : everywhere(wanted);
};

/** Les infusions que porte un document : personnage (ou son jeton), ou objet. */
export function infusionsOn(ref: Ref): Infusion[] {
  const found = resolve(ref) as unknown as ItemDocument | null;
  return infusionsIn(found?.documentName === 'Item' ? found.effects : actorOf(ref).effects);
}

/**
 * Ses poses en attente. L'action doit être la sienne : la copie d'un personnage, ou un jeton non lié, porte les traces de
 * l'original, qui ne sont pas à rendre deux fois.
 */
export const pendingOf = (author: ActorDocument): Record<string, PendingInfusion> =>
  Object.fromEntries(
    Object.entries(
      (author.flags[MODULE_ID]?.pending ?? {}) as Record<string, PendingInfusion | null>,
    ).flatMap(([id, trace]) =>
      typeof trace?.points === 'number' && trace.item?.startsWith(`${author.uuid}.`)
        ? [[id, structuredClone(trace)]]
        : [],
    ),
  );

export const ranksOf =
  (actor: ActorDocument) =>
  (skill: string): number =>
    actor.system.skills?.[skill]?.rank ?? 0;

export function investitureOf(actor: ActorDocument): { value: number; max: number | null } {
  const { value, max } = actor.system.resources?.inv ?? {};
  const limit = typeof max === 'object' ? max.value : max;
  return { value: value ?? 0, max: typeof limit === 'number' ? limit : null };
}
