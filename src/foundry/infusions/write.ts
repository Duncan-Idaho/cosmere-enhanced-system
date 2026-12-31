// Créer, réinfuser, drainer, reprendre, déplacer, finir une infusion, et refuser une pose en attente. Ici quand ce client a
// les droits sur tout ce qu'il faut écrire ; sinon chez le MJ actif, qui vérifie qui demande.
import type {
  ActionRule,
  Infusion,
  InfusionData,
  InfusionInto,
  InfusionRefusal,
  InfusionResult,
  InfusionTarget,
  InfusionUpkeep,
  InfuseOptions,
  PendingInfusion,
  Reason,
  Ref,
  RuleRequest,
  StatusId,
  TokenSpot,
} from '../../api/types';
import { MODULE_ID } from '../../constants';
import {
  credited,
  following,
  infusionName,
  isPoints,
  isUpkeep,
  neededRanks,
  readInfusionData,
  renamed,
  room,
  upkeepWith,
} from '../../infusions/data';
import { isSpot } from '../../infusions/tokens';
import { catalogApi } from '../catalog';
import { actorOf, config, generation, logError, resolve, translate } from '../environment';
import { alertNoGM } from '../no-gm';
import { holder } from '../read';
import { senderOf } from '../sender';
import type { ActorDocument, EffectDocument, ItemDocument } from '../types';
import { idFor } from '../action-apply';
import { infusionBody } from './body';
import { startOf } from './clock';
import { createCarrier, createdFor, removeCreated } from './created';
import { hasZones, regionAt, zoneFlags } from './region';
import { createTile, type Picture } from './tile';
import { announced } from './operation';
import {
  actorAt,
  childrenOf,
  dataOf,
  effectOf,
  findInfusion,
  hostActor,
  infusionsIn,
  investitureOf,
  originOf,
  pendingOf,
  ranksOf,
  readInfusion,
} from './read';

export type InfusionRequest =
  | { type: 'infuse'; author: string; options: InfuseOptions }
  | { type: 'reinfuse'; id: string; points: number; reason?: Reason }
  | { type: 'drain'; id: string; points: number; by?: string; reason?: Reason }
  | { type: 'recover'; id: string; points?: number; reason?: Reason }
  | { type: 'move'; id: string; into: InfusionInto; reason?: Reason }
  | { type: 'end'; id: string; reason?: Reason }
  | { type: 'show'; id: string; picture: Picture }
  | { type: 'refuse'; request: RuleRequest };

const QUERY = `${MODULE_ID}.infusions`;
const MANUAL: Reason = { rule: 'manual' };

const refuse = (refused: InfusionRefusal): InfusionResult => ({ ok: false, refused });

// ---------------------------------------------------------------------------------------------------------------------
// Où poser
// ---------------------------------------------------------------------------------------------------------------------

/** Un porteur : le personnage sur qui écrire, et ce qu'il faut y écrire. */
export interface Host {
  target: InfusionTarget;
  actor: ActorDocument;
  item?: ItemDocument;
  location?: string;
  /** Le nom de l'objet à créer. */
  create?: string;
  /** UUID de la région qui dit où est le lieu (Foundry 14). */
  zone?: string;
  /** Le jeton à créer : `actor` est alors l'auteur. */
  token?: TokenSpot;
}

const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

const actorIn = (ref: Ref): ActorDocument | null => {
  try {
    return actorOf(ref);
  } catch {
    return null;
  }
};

/** Un personnage donné comme document a aussi un `token` : le sien. */
const makesToken = (into: InfusionInto): into is { token: TokenSpot } =>
  typeof into === 'object' && 'token' in into && !('documentName' in into);

/** Le porteur que désigne `into` ; `null` : illisible, disparu, ou hors d'un inventaire. */
export function hostOf(into: InfusionInto | null | undefined, author: ActorDocument): Host | null {
  if (!into) return null;
  if (into === 'self') return { target: 'self', actor: author };
  if (typeof into === 'object' && 'location' in into) {
    if (!isText(into.location)) return null;
    const host = { target: 'location', actor: author, location: into.location.trim() } as const;
    if (into.zone === undefined) return host;
    // Une région de Foundry 14, qui n'est pas déjà la zone d'une autre infusion.
    const region = hasZones()
      ? regionAt(typeof into.zone === 'string' ? into.zone : into.zone.uuid)
      : null;
    return region && !zoneFlags(region).infusion ? { ...host, zone: region.uuid } : null;
  }
  if (typeof into === 'object' && 'create' in into) {
    const actor = into.create?.on ? actorIn(into.create.on) : null;
    if (!actor || !isText(into.create.name)) return null;
    return { target: 'item', actor, create: into.create.name.trim() };
  }
  if (makesToken(into)) {
    return isSpot(into.token) ? { target: 'character', actor: author, token: into.token } : null;
  }
  const found = resolve(into) as unknown as ItemDocument | null;
  if (found?.documentName === 'Item') {
    const actor = holder(found);
    return actor && { target: 'item', actor, item: found };
  }
  const actor = actorIn(into);
  return actor && { target: actor.uuid === author.uuid ? 'self' : 'character', actor };
}

/** `into` tel qu'il voyage : des UUID, jamais un document. */
export function portable(into: InfusionInto): InfusionInto {
  const uuid = (ref: Ref) => (typeof ref === 'string' ? ref : ref.uuid);
  if (typeof into === 'string') return into;
  if ('location' in into) {
    return { location: into.location, ...(into.zone ? { zone: uuid(into.zone) } : {}) };
  }
  if ('create' in into) return { create: { name: into.create.name, on: uuid(into.create.on) } };
  if (makesToken(into)) {
    const { like, ...spot } = into.token;
    return { token: { ...spot, ...(like ? { like: uuid(like) } : {}) } };
  }
  return uuid(into);
}

// ---------------------------------------------------------------------------------------------------------------------
// Écrire
// ---------------------------------------------------------------------------------------------------------------------

/** Les écritures d'infusion de ce client passent l'une après l'autre : elles lisent des points, puis les récrivent. */
let last: Promise<unknown> = Promise.resolve();
export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const result = last.then(task);
  last = result.catch(() => undefined);
  return result;
}

/** De quoi retirer une clé d'un drapeau dans une mise à jour : Foundry 14 a sa propre écriture. */
export function without(path: string, key: string): Record<string, unknown> {
  if (generation() < 14) return { [`${path}.-=${key}`]: null };
  const { ForcedDeletion } = (
    foundry.data as unknown as { operators: { ForcedDeletion: new () => object } }
  ).operators;
  return { [`${path}.${key}`]: new ForcedDeletion() };
}

const FLAGS = `flags.${MODULE_ID}`;
const INVESTITURE = 'system.resources.inv.value';

export const refunded = (author: ActorDocument, points: number) => {
  const { value, max } = investitureOf(author);
  return { [INVESTITURE]: credited(value, max, points) };
};

export const register = (author: ActorDocument, id: string, effect: string) =>
  author.update({ [`${FLAGS}.infusions.${id}`]: effect });

export const unregister = (author: ActorDocument, id: string) =>
  author.update(without(`${FLAGS}.infusions`, id));

/** L'effet à créer, selon ce qui porte l'infusion. */
interface Content {
  name: string;
  img?: string;
  origin?: string | null;
  [key: string]: unknown;
}

function effectData(content: Content, data: InfusionData): Content {
  const flags = content.flags as Record<string, object | undefined> | undefined;
  return {
    ...content,
    transfer: false,
    flags: { ...flags, [MODULE_ID]: { ...flags?.[MODULE_ID], infusion: data } },
  };
}

/** Crée l'effet chez son porteur, et l'objet simple ou le jeton qui le porte s'il est à faire. */
async function createOn(
  host: Host,
  effect: { origin?: string | null },
  data: InfusionData,
  operation: object,
): Promise<string | null> {
  if (host.token) {
    const solid = effect.origin ? ruleAt(effect.origin)?.infuses?.token?.solid : undefined;
    return createCarrier(host.token, { author: host.actor, effect, id: data.id, solid }, operation);
  }
  if (host.create) {
    const item = { name: host.create, type: 'loot', effects: [effect] };
    const [made] = (await host.actor.createEmbeddedDocuments(
      'Item',
      [item],
      operation,
    )) as ItemDocument[];
    return [...(made?.effects ?? [])][0]?.uuid ?? null;
  }
  const parent = host.item ?? host.actor;
  // Le système veut un `_id` sur un effet à un seul état.
  const created = await parent.createEmbeddedDocuments('ActiveEffect', [effect], {
    ...operation,
    keepId: '_id' in effect,
  });
  return (created as EffectDocument[])[0]?.uuid ?? null;
}

const located = ({ target, location, create, zone, token }: Host): Partial<InfusionData> => ({
  target,
  ...(location ? { location } : {}),
  ...(zone ? { zone } : {}),
  ...(create || token ? { madeCarrier: true as const } : {}),
});

/** Relie la région à son infusion : sa pose n'est plus attendue. Les jetons qui s'y trouvent sont pris (zones.ts). */
async function link({ zone }: Host, id: string): Promise<void> {
  const region = regionAt(zone);
  if (!region) return;
  await region.update({
    [`${FLAGS}.infusion`]: id,
    ...(zoneFlags(region).pending ? without(FLAGS, 'pending') : {}),
  });
}

/** Chez l'auteur, le nom d'une zone dit qu'il la maintient, sans la subir. */
const maintained = () => ` (${translate('CES.Infusions.Zone.Maintained')})`;
const zoneName = (name: string) => `${name}${maintained()}`;

/** Le nom d'une infusion qui n'a plus de zone. */
export const unzoned = (name: string): string => name.replace(maintained(), '');

/**
 * Le nom et l'image de l'effet, ceux de l'action, et ce que l'infusion fait à sa cible. L'effet d'un lieu vit sur l'auteur,
 * qui ne doit pas le subir : il ne fait rien.
 */
async function contentFor(
  origin: string | null | undefined,
  points: number | null,
  { target, actor, zone }: Host,
  author: ActorDocument,
): Promise<Content> {
  const found = origin ? (resolve(origin) as unknown as ItemDocument | null) : null;
  const item = found?.documentName === 'Item' ? found : null;
  const { statuses, changes, description, flags } =
    (target === 'location' ? null : await infusionBody(item, author)) ?? {};
  return {
    name: infusionName(
      zone
        ? zoneName(item?.name ?? translate('CES.Infusions.Name'))
        : (item?.name ?? translate('CES.Infusions.Name')),
      points,
    ),
    img: item?.img ?? 'icons/svg/aura.svg',
    ...(origin ? { origin } : {}),
    ...(statuses?.length ? { statuses } : {}),
    ...(statuses?.length === 1 && target !== 'item'
      ? { _id: idFor(actor, statuses[0] as StatusId) ?? foundry.utils.randomID() }
      : {}),
    ...(changes?.length ? (generation() < 14 ? { changes } : { system: { changes } }) : {}),
    ...(description ? { description } : {}),
    ...(flags ? { flags: { [MODULE_ID]: flags } } : {}),
  };
}

/** Un état auquel la cible est immunisée : rien n'est posé. Dans un objet, l'effet n'agit sur personne. */
const immune = ({ target, actor }: Host, { statuses }: Content): boolean =>
  target !== 'item' &&
  ((statuses ?? []) as string[]).some((id) => actor.system.immunities?.condition?.[id]);

const ruleAt = (uuid: string): ActionRule | null =>
  resolve(uuid) ? (catalogApi.find(uuid as never) as ActionRule | null) : null;

/** La cadence que dit l'action, avec ce qu'y changent les talents de l'auteur. */
function upkeepOf(
  author: ActorDocument,
  surge: string,
  target: InfusionTarget,
  origin: string | undefined,
): InfusionUpkeep {
  const ruleOf = (item: unknown) => catalogApi.find(item as never) as ActionRule | null;
  const base = origin && resolve(origin) ? ruleOf(origin)?.infuses?.upkeep : undefined;
  const talents = [...author.items].flatMap((item) => ruleOf(item)?.infusionUpkeep ?? []);
  return upkeepWith(base ?? {}, surge, target, talents, ranksOf(author));
}

export async function infuse(
  author: ActorDocument,
  host: Host,
  options: InfuseOptions,
): Promise<InfusionResult> {
  const { surge, points: given, origin, parent, reason = MANUAL } = options;
  const upkeep = options.upkeep ?? upkeepOf(author, surge, host.target, origin);
  const points = host.target === 'self' || parent ? null : (given ?? null);
  if (points === null && host.target !== 'self' && !parent) return refuse('invalid');
  const linked = parent ? findInfusion(parent) : null;
  if (parent && linked?.author !== author.uuid) return refuse('absent');
  // Une cible en plus d'une cible en plus dépend de la même origine.
  const source = linked && originOf(linked);
  if (parent && !source) return refuse('absent');
  const data = readInfusionData({
    id: foundry.utils.randomID(),
    author: author.uuid,
    surge,
    points,
    upkeep,
    progress: 0,
    last: startOf(author.uuid, host.actor.uuid),
    ...(source ? { parent: source.id } : {}),
    ...located(host),
  });
  if (!data) return refuse('invalid');
  const mark = { change: 'infused', id: data.id, before: null, delta: points ?? 0 } as const;
  const content = await contentFor(origin, source ? source.points : points, host, author);
  if (source && source.points === null) {
    const kept = translate('CES.Infusions.KeptBy', { name: foundry.utils.escapeHTML(author.name) });
    content.description = `${(content.description as string | undefined) ?? ''}<p>${kept}</p>`;
  }
  if (immune(host, content)) return refuse('immune');
  let effect: string | null = null;
  const change = await announced(reason, mark, async (operation) => {
    effect = await createOn(host, effectData(content, data), data, operation);
  });
  if (!change || !effect) return refuse('invalid');
  await register(author, data.id, effect);
  await link(host, data.id);
  return { ok: true, change };
}

/** Où en est la cadence. */
type Track = Pick<InfusionData, 'progress' | 'last'>;

const tracked = ({ progress, last }: Track) => ({
  [`${FLAGS}.infusion.progress`]: progress,
  [`${FLAGS}.infusion.last`]: last,
});

/** Note un round compté, sans annonce : rien ne se voit changer. */
export const trackRounds = (infusion: Infusion, track: Track) =>
  effectOf(infusion)?.update(tracked(track));

/** Change les points d'une infusion qui dure. */
export async function setPoints(
  infusion: Infusion,
  points: number,
  reason: Reason,
  track?: Track,
): Promise<InfusionResult> {
  const effect = effectOf(infusion);
  if (!effect) return refuse('absent');
  const mark = {
    change: 'points',
    id: infusion.id,
    before: infusion,
    delta: points - infusion.points!,
  } as const;
  const change = await announced(reason, mark, (operation) =>
    effect.update(
      {
        name: renamed(effect.name, infusion.points, points),
        [`${FLAGS}.infusion.points`]: points,
        ...(track ? tracked(track) : {}),
      },
      operation,
    ),
  );
  return change ? { ok: true, change } : refuse('invalid');
}

/**
 * Celle qui portait les points n'est plus : une de ses cibles en plus les reçoit et devient l'origine des autres. Les
 * autres sont reliées avant qu'elle ne reçoive les points : partie à son tour, elle a déjà ses héritières. Partie avant de
 * les recevoir, elle laisse sa place à la suivante.
 */
export async function bequeath(gone: Infusion): Promise<boolean> {
  const owned = childrenOf(gone).filter((child) => {
    const effect = effectOf(child);
    return effect && hostActor(effect)?.isOwner;
  });
  const reason: Reason = { rule: 'manual', label: translate('CES.Infusions.Inherited') };
  /** Faux : l'effet a disparu pendant l'écriture. */
  const written = async (child: Infusion, write: (effect: EffectDocument) => Promise<unknown>) => {
    const effect = effectOf(child);
    if (!effect) return false;
    try {
      return !!(await write(effect));
    } catch (error) {
      if (effectOf(child)) throw error;
      return false;
    }
  };
  for (const heir of owned) {
    if (!effectOf(heir)) continue;
    for (const other of owned) {
      if (other.id === heir.id) continue;
      await written(other, (effect) => effect.update({ [`${FLAGS}.infusion.parent`]: heir.id }));
    }
    const mark = { change: 'points', id: heir.id, before: heir, delta: 0 } as const;
    const done = await written(heir, (effect) =>
      announced(reason, mark, (operation) =>
        effect.update(
          {
            name: following(effect.name, gone.points!),
            [`${FLAGS}.infusion.points`]: gone.points,
            ...tracked(gone),
            ...without(`${FLAGS}.infusion`, 'parent'),
          },
          operation,
        ),
      ),
    );
    if (done) return true;
  }
  return false;
}

/** Retire l'effet, et l'objet créé pour lui. Celui qui veille (watch.ts) finit ce qui en dépend et tient la liste. */
async function discard(infusion: Infusion, operation: object): Promise<void> {
  const effect = effectOf(infusion);
  const parent = effect?.parent;
  if (!effect || !parent) return;
  if (parent.documentName === 'Actor' && createdFor(parent) === infusion.id) {
    await removeCreated(parent, operation);
    return;
  }
  if (infusion.madeCarrier && parent.documentName === 'Item' && parent.parent) {
    const heir = infusionsIn(parent.effects).find(({ id }) => id !== infusion.id);
    if (!heir) {
      await parent.parent.deleteEmbeddedDocuments('Item', [parent.id], operation);
      return;
    }
    // Une autre infusion y vit encore : c'est elle qui emportera l'objet.
    await effectOf(heir)?.update({ [`${FLAGS}.infusion.madeCarrier`]: true });
  }
  await parent.deleteEmbeddedDocuments('ActiveEffect', [effect.id], operation);
}

export async function finish(infusion: Infusion, reason: Reason): Promise<InfusionResult> {
  const { id, points } = infusion;
  const mark = { change: 'ended', id, before: infusion, delta: -(points ?? 0) } as const;
  const change = await announced(reason, mark, (operation) => discard(infusion, operation));
  return change ? { ok: true, change } : refuse('invalid');
}

/** Retire des points ; à 0, l'infusion finit. */
function withdraw(infusion: Infusion, asked: number, reason: Reason): Promise<InfusionResult> {
  const left = infusion.points! - asked;
  return left > 0 ? setPoints(infusion, left, reason) : finish(infusion, reason);
}

async function reinfuse(author: ActorDocument, infusion: Infusion, points: number, reason: Reason) {
  const { value } = investitureOf(author);
  if (value < points) return refuse('notEnough');
  await author.update({ [INVESTITURE]: value - points });
  const result = await setPoints(infusion, infusion.points! + points, reason);
  if (!result.ok) await author.update(refunded(author, points));
  return result;
}

/** Seulement ce que l'auteur peut recevoir : le reste demeure dans l'infusion. */
async function recover(author: ActorDocument, infusion: Infusion, asked: number, reason: Reason) {
  const { value, max } = investitureOf(author);
  const points = Math.min(asked, room(value, max));
  if (points < 1) return refuse('full');
  const result = await withdraw(infusion, points, reason);
  if (result.ok) await author.update(refunded(author, -result.change.delta));
  return result;
}

async function move(
  author: ActorDocument,
  infusion: Infusion,
  host: Host,
  reason: Reason,
): Promise<InfusionResult> {
  const effect = effectOf(infusion);
  if (!effect) return refuse('absent');
  // Sur soi, une infusion puise dans l'investiture de l'auteur : elle n'a pas de points, et ne se change pas en une autre.
  if ((host.target === 'self') !== (infusion.points === null && !infusion.parent)) {
    return refuse('invalid');
  }
  const { id } = infusion;
  const data = dataOf(infusion);
  delete data.location;
  delete data.madeCarrier;
  // L'ancienne zone part avec le lieu qu'elle disait (zones.ts).
  delete data.zone;
  delete data.tile;
  // Un lieu n'a pas ce que l'infusion fait à une cible : il se relit sur l'action en venant d'un lieu, ou en y allant.
  const placed = infusion.target === 'location' || host.target === 'location';
  const fresh = placed ? await contentFor(effect.origin, infusion.points, host, author) : null;
  // Le nom dit la zone : il change quand elle arrive ou s'en va.
  const renames = !!infusion.zone || !!host.zone;
  const content = fresh
    ? { ...fresh, ...(renames ? {} : { name: effect.name }) }
    : (effect.toObject() as Content);
  if (!placed) delete content._id;
  const [status, ...others] = (content.statuses ?? []) as StatusId[];
  if (status && !others.length && host.target !== 'item') {
    content._id = idFor(host.actor, status) ?? foundry.utils.randomID();
  }
  if (immune(host, content)) return refuse('immune');
  const moved = { ...data, ...located(host) };
  const next = effectData(content, moved);
  let uuid: string | null = null;
  const mark = { change: 'moved', id, before: infusion, delta: 0 } as const;
  const change = await announced(reason, mark, async (operation) => {
    uuid = await createOn(host, next, moved, operation);
  });
  if (!change || !uuid) return refuse('invalid');
  await register(author, id, uuid);
  await link(host, id);
  const silent = { change: null, id, before: infusion, delta: 0 };
  await announced(reason, silent, (operation) => discard(infusion, operation));
  return { ok: true, change };
}

/** Montre par une tuile une infusion de lieu : seul un MJ peut en créer une. Sans annonce, l'infusion ne change pas. */
async function show(infusion: Infusion, picture: Picture): Promise<InfusionResult> {
  const effect = effectOf(infusion);
  if (!effect || infusion.target !== 'location' || infusion.zone || infusion.tile) {
    return refuse('invalid');
  }
  const tile = await createTile(picture, infusion.id);
  if (!tile) return refuse('invalid');
  await effect.update({
    [`${FLAGS}.infusion.tile`]: tile.uuid,
    ...(isText(picture.label) ? { [`${FLAGS}.infusion.location`]: picture.label.trim() } : {}),
  });
  const after = readInfusion(effect);
  const user = game.user!.id!;
  return {
    ok: true,
    change: { change: 'moved', before: infusion, after, delta: 0, reason: MANUAL, user },
  };
}

/** Efface la trace d'une demande ; `null` : déjà réglée. Les points sont ceux de la trace, jamais ceux de la carte. */
export async function takePending(
  author: ActorDocument,
  id: string,
): Promise<PendingInfusion | null> {
  const trace = pendingOf(author)[id];
  if (!trace) return null;
  await author.update(without(`${FLAGS}.pending`, id));
  return trace;
}

const refusal = (item: string): Reason => ({
  rule: 'infusion.place',
  label: translate('CES.Infusions.Refused'),
  item,
});

/** Rend à l'auteur l'investiture d'une pose qui n'aura pas lieu. `id` : la trace, si elle est encore là. */
export async function refund(
  author: ActorDocument,
  { points, item }: PendingInfusion,
  id?: string,
): Promise<InfusionResult> {
  const mark = { change: 'refused', id: id ?? '', before: null, delta: -points } as const;
  const change = await announced(refusal(item), mark, (operation) =>
    // D'une seule écriture : ni rendue deux fois, ni effacée sans être rendue.
    author.update(
      { ...refunded(author, points), ...(id ? without(`${FLAGS}.pending`, id) : {}) },
      operation,
    ),
  );
  return change ? { ok: true, change } : refuse('invalid');
}

/** L'auteur disparaît : ce qu'il faut encore de lui est gardé dans ses infusions. */
export async function orphan(infusion: Infusion, author: ActorDocument): Promise<void> {
  const ranks = Object.fromEntries(
    neededRanks(infusion).map((skill) => [skill, ranksOf(author)(skill)]),
  );
  await effectOf(infusion)?.update({ [`${FLAGS}.infusion.orphan`]: { name: author.name, ranks } });
}

// ---------------------------------------------------------------------------------------------------------------------
// Qui peut demander quoi
// ---------------------------------------------------------------------------------------------------------------------

interface UserDocument {
  id: string;
  isGM: boolean;
}

type Owned = ActorDocument & { testUserPermission(user: UserDocument, level: string): boolean };

export const userAt = (id: string): UserDocument | null =>
  (game.users!.get(id) as unknown as UserDocument | undefined) ?? null;

export const owns = (user: UserDocument | null, actor: ActorDocument | null): boolean =>
  !!user && (user.isGM || !!(actor as Owned | null)?.testUserPermission(user, 'OWNER'));

interface Task {
  /** Les personnages à écrire : sans droits sur tous, c'est au MJ actif. */
  writes: (ActorDocument | null)[];
  /** Au MJ actif dès qu'il y en a un, même avec les droits : une demande ne se règle que chez lui. */
  central?: boolean;
  /** Faux : une région à écrire n'est pas à ce client. */
  reachable?: boolean;
  play(): Promise<InfusionResult>;
}

const actorOfDocument = (ref: string): ActorDocument | null => {
  const found = resolve(ref) as unknown as ItemDocument | null;
  return found?.documentName === 'Item' ? holder(found) : actorIn(ref);
};

/** Une région se possède ; un jeton et son personnage ne se créent et ne se suppriment que chez un MJ. */
const reaches = ({ zone, token }: Host): boolean =>
  token ? game.user!.isGM : !zone || !!regionAt(zone)?.isOwner;

/** Ce que fait la demande, si cet utilisateur en a le droit. */
function prepare(
  request: InfusionRequest,
  user: UserDocument | null,
): Task | { refused: InfusionRefusal } {
  if (request.type === 'infuse') {
    const author = actorIn(request.author);
    if (!author) return { refused: 'invalid' };
    if (!owns(user, author)) return { refused: 'noRight' };
    const { options } = request;
    const host = hostOf(options.into, author);
    if (!host || (options.upkeep !== undefined && !isUpkeep(options.upkeep))) {
      return { refused: 'invalid' };
    }
    return {
      writes: [author, host.actor],
      central: !!host.token,
      reachable: reaches(host),
      play: () => infuse(author, host, options),
    };
  }

  if (request.type === 'refuse') {
    const { actor, data } = request.request;
    const author = actorIn(actor);
    if (!author) return { refused: 'invalid' };
    const target = hostOf(data.into as InfusionInto | undefined, author);
    if (!user?.isGM && !(target && owns(user, target.actor))) return { refused: 'noRight' };
    const id = String(data.request);
    return {
      writes: [author],
      central: true,
      play: async () => {
        const trace = pendingOf(author)[id];
        return trace ? refund(author, trace, id) : refuse('settled');
      },
    };
  }

  const infusion = findInfusion(request.id);
  const effect = infusion && effectOf(infusion);
  if (!infusion || !effect) return { refused: 'absent' };
  const author = actorAt(infusion.author);
  const carrier = hostActor(effect);
  // Finir une infusion qui a son jeton le supprime.
  const reachable = game.user!.isGM || !(carrier && createdFor(carrier));
  const reason = ('reason' in request && request.reason) || MANUAL;
  // Relue au moment d'écrire : une autre écriture a pu passer avant celle-ci.
  const fresh = (play: (now: Infusion) => Promise<InfusionResult>) => async () => {
    const now = findInfusion(infusion.id);
    return now ? play(now) : refuse('absent');
  };

  if (request.type !== 'drain' && !owns(user, author)) return { refused: 'noRight' };
  if (request.type === 'end') {
    return { writes: [carrier], reachable, play: fresh((now) => finish(now, reason)) };
  }
  if (request.type === 'show') {
    return {
      writes: [author, carrier],
      reachable: game.user!.isGM,
      play: fresh((now) => show(now, request.picture)),
    };
  }
  if (request.type === 'move') {
    if (!author) return { refused: 'absent' };
    const host = hostOf(request.into, author);
    if (!host) return { refused: 'invalid' };
    return {
      writes: [author, carrier, host.actor],
      central: !!host.token,
      reachable: reachable && reaches(host),
      play: fresh((now) => move(author, now, host, reason)),
    };
  }

  // Les points d'une cible en plus sont ceux de l'infusion d'origine : c'est elle qui change.
  const source = originOf(infusion);
  const origin = source && effectOf(source);
  if (!source || !origin) return { refused: 'absent' };
  const shared = (play: (now: Infusion) => Promise<InfusionResult>) =>
    fresh(async (now) => {
      const from = originOf(now);
      return from ? play(from) : refuse('absent');
    });

  if (request.type === 'drain') {
    const by = request.by ? actorOfDocument(request.by) : null;
    if (!owns(user, carrier) && !(by && owns(user, by))) return { refused: 'noRight' };
    if (source.points === null || !isPoints(request.points)) return { refused: 'invalid' };
    return {
      writes: [hostActor(origin)],
      reachable,
      play: shared((now) => withdraw(now, request.points, reason)),
    };
  }

  // L'auteur a disparu : personne à payer, ni à qui rendre.
  if (!author) return { refused: 'absent' };
  const { points } = request;
  if (source.points === null || (points !== undefined && !isPoints(points))) {
    return { refused: 'invalid' };
  }
  if (request.type === 'reinfuse') {
    if (points === undefined) return { refused: 'invalid' };
    return {
      writes: [author, hostActor(origin)],
      play: shared((now) => reinfuse(author, now, points, reason)),
    };
  }
  return {
    writes: [author, hostActor(origin)],
    reachable,
    play: shared((now) => recover(author, now, points ?? now.points!, reason)),
  };
}

/** Sans MJ connecté, un joueur n'écrit que sur ses propres personnages : le dire à tous. */
function alertRefusal(asked: InfusionRequest, writes: Task['writes']): Promise<void> {
  const foreign = writes.filter((actor) => actor && !actor.isOwner);
  // Un jeton créé est à l'auteur, mais seul un MJ peut le supprimer.
  const others = foreign.length ? foreign : writes;
  return alertNoGM({
    cause: 'infusion',
    key: `infusion:${asked.type}:${'id' in asked ? asked.id : ''}:${others.map((actor) => actor?.uuid)}`,
    actors: others,
    data: { user: game.user!.name!, gesture: translate(`CES.NoGM.Gesture.${asked.type}`) },
  });
}

/** Fait la demande ici, ou chez le MJ actif. */
export async function request(asked: InfusionRequest): Promise<InfusionResult> {
  const task = prepare(asked, game.user as unknown as UserDocument);
  if ('refused' in task) return refuse(task.refused);
  const gm = game.users!.activeGM as unknown as {
    isSelf: boolean;
    query(name: string, data: object, options: object): Promise<InfusionResult>;
  } | null;
  const mine = task.writes.every((actor) => actor?.isOwner) && task.reachable !== false;
  if (mine && (!task.central || !gm || gm.isSelf)) return exclusive(task.play);
  if (!gm) {
    await alertRefusal(asked, task.writes);
    return refuse('noGM');
  }
  return gm.query(QUERY, asked, { timeout: 30_000 });
}

export function registerInfusionsQuery(): void {
  config().queries[QUERY] = async (asked: InfusionRequest): Promise<InfusionResult> => {
    if (!game.user!.isGM) return refuse('noGM');
    try {
      const sender = await senderOf(asked);
      const task = prepare(asked, sender ? userAt(sender) : null);
      return 'refused' in task ? refuse(task.refused) : await exclusive(task.play);
    } catch (error) {
      logError('infusions query', error);
      throw error;
    }
  };
}
