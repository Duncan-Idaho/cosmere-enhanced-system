// La liste d'effets de la fiche du système ne lit que les effets des objets. Elle est complétée par ceux posés sur le
// personnage, infusions comprises, avant que le système la dessine : ses gestes et sa recherche valent donc pour eux.
import type { Infusion } from '../api/types';
import { logError, resolve, translate } from '../foundry/environment';
import { createdFor } from '../foundry/infusions/created';
import { actorAt, hostActor, pointsOf, readInfusion } from '../foundry/infusions/read';
import { holder } from '../foundry/read';
import type { ActorDocument, EffectDocument, ItemDocument } from '../foundry/types';
import { sheetEnabled } from '../settings/settings';
import { element } from './dom';
import { type EffectListType, hasRow, isStored, lasts, listOf } from './effect-rows';
import type { Application } from './index';
import { skillOptions } from './words';

const SELECTOR = 'app-actor-effects-list';

type Item = ItemDocument & { getEffectsOfType(type: EffectListType): EffectDocument[] };
/** Ce que le modèle du système lit d'un effet. */
type Row = Pick<EffectDocument, 'id' | 'uuid' | 'name' | 'img' | 'active'> & {
  parent: { id: string | null; name: string } | null;
};
/** Un effet seul, ou un objet et ses effets. */
type Entry = EffectDocument | Row | [Item, EffectDocument[]];

interface Context {
  effectsSearch: { text: string };
  effects: Entry[];
}

interface EffectsList {
  application: { actor: ActorDocument };
  itemState: Record<string, { expanded: boolean }>;
  itemData: Record<string, { descriptionHTML?: string; isEffectsContainer: boolean }>;
}

type Prepare = (
  this: EffectsList,
  params: { type: EffectListType },
  context: Context,
  ...rest: unknown[]
) => Promise<Context>;

// ---------------------------------------------------------------------------------------------------------------------
// Ce qui ne se dit pas à tous
// ---------------------------------------------------------------------------------------------------------------------

/** Le nom d'un PNJ que ce joueur n'a pas le droit de voir ne lui est pas dit. */
function isKnown(actor: ActorDocument): boolean {
  const { testUserPermission } = actor as unknown as {
    testUserPermission(user: unknown, level: string): boolean;
  };
  return (
    game.user!.isGM ||
    !!actor.hasPlayerOwner ||
    testUserPermission.call(actor, game.user, 'LIMITED')
  );
}

/** Rien ne trahit une illusion : l'infusion d'un jeton créé pour elle n'est vue que de qui le possède. */
function isHidden(effect: EffectDocument): boolean {
  const host = readInfusion(effect) && hostActor(effect);
  return !!host && !!createdFor(host) && !host.isOwner;
}

// ---------------------------------------------------------------------------------------------------------------------
// Les lignes
// ---------------------------------------------------------------------------------------------------------------------

/** D'où vient l'effet : l'action ou le talent, comme le système nomme l'objet qui porte les autres. */
function sourceOf(effect: EffectDocument, actor: ActorDocument): string {
  if (!effect.origin) return actor.name;
  const origin = resolve(effect.origin, effect) as unknown as ActorDocument | ItemDocument | null;
  if (!origin?.name) return '';
  const owner = origin.documentName === 'Item' ? holder(origin) : origin;
  return owner?.documentName === 'Actor' && !isKnown(owner) ? '' : origin.name;
}

const rowOf = (effect: EffectDocument, actor: ActorDocument): Row => {
  const { id, uuid, name, img, active } = effect;
  return { id, uuid, name, img, active, parent: { id: actor.id, name: sourceOf(effect, actor) } };
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Ce que le système prépare pour chaque ligne : repliée, et sa description. */
async function describe(list: EffectsList, effect: EffectDocument): Promise<void> {
  const { TextEditor } = foundry.applications.ux as unknown as {
    TextEditor: {
      implementation: { enrichHTML(text: string, options: object): Promise<string> };
    };
  };
  list.itemState[effect.id] ??= { expanded: false };
  list.itemData[effect.id] = {
    descriptionHTML: await TextEditor.implementation.enrichHTML(effect.description ?? '', {
      relativeTo: effect.parent,
    }),
    isEffectsContainer: false,
  };
}

async function complete(
  list: EffectsList,
  type: EffectListType,
  given: Entry[],
  search: string,
): Promise<Entry[]> {
  const { actor } = list.application;
  const found = ({ name }: { name: string }) => name.toLocaleLowerCase().includes(search);
  const shown = (effect: EffectDocument) => !isStored(effect) && !isHidden(effect) && found(effect);

  const groups = new Map<Item, EffectDocument[]>();
  const containers: Entry[] = [];
  for (const entry of given) {
    const [item, effects] = Array.isArray(entry)
      ? entry
      : ([entry.parent as Item, [entry as EffectDocument]] as const);
    // Un conteneur d'effets vide, que le système montre pour le remplir.
    if (!effects.length) {
      if (found(item)) containers.push([item, []]);
      continue;
    }
    // Une durée du socle en Foundry 13, ou de l'investiture, que le système ne sait pas lire : dans l'autre liste.
    groups.set(
      item,
      effects.filter((effect) => shown(effect) && !(type === 'passive' && lasts(effect))),
    );
  }
  if (type === 'temporary') {
    for (const item of actor.items as Iterable<Item>) {
      const more = item.getEffectsOfType('passive').filter((each) => shown(each) && lasts(each));
      if (more.length) groups.set(item, [...(groups.get(item) ?? []), ...more].sort(byName));
    }
  }

  const own = [...actor.effects]
    .filter((effect) => hasRow(effect) && listOf(effect) === type && shown(effect))
    .sort(byName);
  await Promise.all([...own, ...[...groups.values()].flat()].map((each) => describe(list, each)));
  const ofItems = [...groups]
    .filter(([, effects]) => effects.length)
    .sort(([a], [b]) => byName(a, b))
    .map(([item, effects]): Entry => (effects.length === 1 ? effects[0]! : [item, effects]));
  for (const [item] of groups) list.itemState[item.id] ??= { expanded: false };
  for (const [item] of groups) list.itemData[item.id] ??= { isEffectsContainer: false };
  return [...own.map((effect) => rowOf(effect, actor)), ...ofItems, ...containers];
}

/** Le texte cherché arrive en minuscules, et le système le compare aux noms tels quels : ici, sans la casse. */
function wrap(original: Prepare): Prepare {
  return async function (params, context, ...rest) {
    if (sheetEnabled()) {
      try {
        const { effectsSearch } = context;
        const all = { ...context, effectsSearch: { ...effectsSearch, text: '' } };
        const prepared = await original.call(this, params, all, ...rest);
        const search = effectsSearch.text.toLocaleLowerCase();
        const effects = await complete(this, params.type, prepared.effects, search);
        return { ...prepared, effectsSearch, effects };
      } catch (error) {
        logError('sheet, effects list', error);
      }
    }
    return original.call(this, params, context, ...rest);
  };
}

interface HelperOptions {
  data?: { root?: { __application?: { components?: Record<string, object> } } };
}

/**
 * La classe de la liste n'est pas exposée par le système : elle se lit sur la première liste créée, par l'assistant de
 * modèle qui la crée, avant qu'elle se dessine.
 */
export function wrapEffectsList(): void {
  const { helpers, registerHelper } = Handlebars as unknown as {
    helpers: Record<string, ((...args: unknown[]) => unknown) | undefined>;
    registerHelper(name: string, helper: (...args: unknown[]) => unknown): void;
  };
  const create = helpers[SELECTOR];
  if (!create) {
    logError('sheet, effects list', new Error(`${SELECTOR} not found`));
    return;
  }
  let wrapped = false;
  registerHelper.call(Handlebars, SELECTOR, function (this: unknown, ...args: unknown[]) {
    const html = create.apply(this, args);
    try {
      if (!wrapped) {
        const components = (args.at(-1) as HelperOptions).data?.root?.__application?.components;
        const list = Object.values(components ?? {}).find(
          (each) => (each as { selector?: string }).selector === SELECTOR,
        );
        if (list) {
          const prototype = Object.getPrototypeOf(list) as { _prepareContext: Prepare };
          prototype._prepareContext = wrap(prototype._prepareContext);
          wrapped = true;
        }
      }
    } catch (error) {
      logError('sheet, effects list', error);
    }
    return html;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Ce qu'une infusion dit en plus
// ---------------------------------------------------------------------------------------------------------------------

/** L'auteur, pour qui a le droit de le connaître ; disparu, il n'est plus connu que du MJ. */
function authorName({ author, orphan }: Infusion): string | null {
  const actor = actorAt(author);
  if (actor) return isKnown(actor) ? actor.name : null;
  return game.user!.isGM ? (orphan?.name ?? null) : null;
}

/** La surge, les points et l'auteur. */
function noteOf(infusion: Infusion): string {
  const text = (key: string, data?: Record<string, string>) =>
    translate(`CES.Infusions.Row.${key}`, data);
  const surge = new Map(skillOptions()).get(infusion.surge) ?? infusion.surge;
  const points = pointsOf(infusion);
  if (points === null) return [surge, text('Own')].join(' · ');
  const author = authorName(infusion);
  return [
    surge,
    text('Points', { points: String(points) }),
    ...(infusion.parent ? [translate('CES.Infusions.Linked')] : []),
    ...(author ? [text('By', { author })] : []),
  ].join(' · ');
}

/** Sous le nom de chaque infusion de la liste. Une recherche ne redessine que la liste : rien n'est ajouté deux fois. */
export function noteInfusions({ actor, element: sheet }: Application): void {
  if (!actor) return;
  for (const row of sheet.querySelectorAll<HTMLElement>(`${SELECTOR} .effect[data-uuid]`)) {
    row.querySelector('.ces-note')?.remove();
    const effect = resolve(row.dataset.uuid!) as unknown as EffectDocument | null;
    // Un conteneur d'effets a aussi sa ligne.
    if ((effect as { documentName?: string } | null)?.documentName !== 'ActiveEffect') continue;
    const infusion = readInfusion(effect!);
    if (infusion)
      row.querySelector('.name')?.append(element('small', 'ces-note', noteOf(infusion)));
  }
}
