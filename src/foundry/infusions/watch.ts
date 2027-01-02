// Suivre les infusions chez tous les clients : annoncer ce qui leur arrive, quelle que soit la voie. Un seul client, le MJ
// actif (sans lui, qui a fait le geste), tient la suite : la liste de l'auteur, l'identifiant d'une copie, les cibles en
// plus qui finissent avec l'infusion d'origine.
import type { Infusion, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { following } from '../../infusions/data';
import { hooks, logError, translate } from '../environment';
import { alertNoGM, noGM } from '../no-gm';
import type { ActorDocument, EffectDocument, ItemDocument, TokenDocument } from '../types';
import { createdFor, hasToken } from './created';
import { guard, keeps } from './keeper';
import { announce, announced, markOf } from './operation';
import {
  actorAt,
  carriedBy,
  childrenOf,
  effectOf,
  findInfusion,
  hostActor,
  infusionsBy,
  infusionsIn,
  readInfusion,
} from './read';
import {
  bequeath,
  exclusive,
  finish,
  orphan,
  register,
  unregister,
  unzoned,
  without,
} from './write';

/**
 * Un échange (Item Piles) supprime l'objet, puis crée sa copie : le temps d'attendre celle-ci avant de dire que
 * l'infusion est finie.
 */
const EXCHANGE = 1500;
const leaving = new Map<string, ReturnType<typeof setTimeout>>();

const background = (task: () => Promise<unknown>) =>
  void exclusive(task).catch((error: unknown) => logError('infusions', error));

function onCreated(effect: EffectDocument, options: object, user: string): void {
  const infusion = readInfusion(effect);
  if (!infusion) return;
  const { infusion: mark, reason, id } = markOf(options);
  if (mark) {
    if (!mark.change) return;
    const { change, before, delta } = mark;
    announce({ change, before, after: infusion, delta, reason: reason!, user }, id);
    return;
  }
  // La copie d'un personnage créé pour un jeton n'est pas une infusion de plus : elle part (tokens.ts).
  if (effect.parent?.documentName === 'Actor' && createdFor(effect.parent) === infusion.id) return;
  const waiting = leaving.get(infusion.id);
  clearTimeout(waiting);
  leaving.delete(infusion.id);
  const original = findInfusion(infusion.id);
  const copied = !!original && original.effect !== infusion.effect;
  if (keeps(user)) background(() => adopt(effect, infusion, copied));
  // Une copie s'annonce quand elle reçoit son identifiant ; un échange ne change rien à l'infusion.
  if (waiting === undefined && !copied) {
    const delta = infusion.points ?? 0;
    const manual: Reason = { rule: 'manual' };
    announce({ change: 'infused', before: null, after: infusion, delta, reason: manual, user });
  }
}

/** Une infusion arrivée sans nous : elle entre dans la liste de l'auteur, une copie sous un nouvel identifiant. */
async function adopt(effect: EffectDocument, infusion: Infusion, copied: boolean): Promise<void> {
  const host = hostActor(effect);
  // La copie d'un personnage qui s'est infusé lui-même, ou qui a infusé un lieu : l'auteur est la copie.
  const own = infusion.target === 'self' || infusion.target === 'location';
  const author = own ? host : actorAt(infusion.author);
  if (!host?.isOwner) return;
  const id = copied ? foundry.utils.randomID() : infusion.id;
  if (copied || (author && author.uuid !== infusion.author)) {
    const flag = `flags.${MODULE_ID}.infusion`;
    const mark = { change: 'infused', id, before: null, delta: infusion.points ?? 0 } as const;
    await announced({ rule: 'manual' }, mark, (operation) =>
      effect.update(
        {
          [`${flag}.id`]: id,
          [`${flag}.author`]: author?.uuid ?? infusion.author,
          // La zone reste à l'original : la copie est un lieu dit par son texte.
          ...(copied && infusion.zone
            ? { ...without(flag, 'zone'), name: unzoned(effect.name) }
            : {}),
          ...(copied && infusion.tile ? without(flag, 'tile') : {}),
        },
        operation,
      ),
    );
  }
  if (author?.isOwner) await register(author, id, effect.uuid);
  else if (author && noGM()) {
    await alertNoGM({
      cause: 'adopted',
      key: `adopted:${id}`,
      actors: [author, host],
      data: { author: author.name, host: host.name },
    });
  }
}

function onUpdated(effect: EffectDocument, changed: object, options: object, user: string): void {
  const path = `flags.${MODULE_ID}.infusion`;
  if (!foundry.utils.hasProperty(changed, path)) return;
  const { infusion: mark, reason, id } = markOf(options);
  // Un identifiant écrit sans nous (une macro) : l'effet devient une infusion, à tenir comme une arrivée.
  if (!mark && foundry.utils.hasProperty(changed, `${path}.id`)) {
    onCreated(effect, options, user);
    return;
  }
  if (!mark?.change) return;
  const { change, before, delta } = mark;
  const after = readInfusion(effect);
  announce({ change, before, after, delta, reason: reason!, user }, id);
  if (after && change === 'points' && keeps(user)) background(() => tellPoints(after));
}

/** Les cibles en plus disent les points de l'origine : leur nom les suit. */
async function tellPoints({ id }: Infusion): Promise<void> {
  // Relue : les points ont pu changer encore.
  const origin = findInfusion(id);
  if (!origin?.points) return;
  for (const child of childrenOf(origin)) {
    const effect = effectOf(child);
    if (!effect || !hostActor(effect)?.isOwner) continue;
    const name = following(effect.name, origin.points);
    if (name !== effect.name) await effect.update({ name });
  }
}

/** L'infusion n'est plus : annoncée chez tous ; ce qui en dépend finit. */
function ended(infusion: Infusion, options: object, user: string): void {
  const { infusion: mark, reason = { rule: 'manual' }, id } = markOf(options);
  // Un objet peut porter plusieurs infusions : la marque ne vaut que pour celle qu'elle nomme.
  const own = mark?.id === infusion.id ? mark : undefined;
  if (own && !own.change) return;
  // Partie autrement que par `end` ou faute de points, elle ne libère que cette cible : les points passent à une autre.
  // Le premier jeton créé emporte les autres.
  const left = !own && infusion.points !== null && !hasToken(infusion);
  const passed = left && childrenOf(infusion).length > 0;
  announce(
    {
      change: 'ended',
      before: own?.before ?? infusion,
      after: null,
      delta: own?.delta ?? (passed ? 0 : -(infusion.points ?? 0)),
      reason,
      user,
    },
    own && id,
  );
  if (keeps(user)) background(() => clean(infusion, left));
}

async function clean(infusion: Infusion, left: boolean): Promise<void> {
  const author = actorAt(infusion.author);
  if (author?.isOwner) await unregister(author, infusion.id);
  // Celles qu'on n'a pas le droit d'écrire : sans MJ, elles restent sans origine.
  const stranded = childrenOf(infusion).filter((child) => {
    const effect = effectOf(child);
    return effect && !hostActor(effect)?.isOwner;
  });
  const hosts = stranded.flatMap((child) => hostActor(effectOf(child)!) ?? []);
  if (left) {
    const inherited = await bequeath(infusion);
    if (stranded.length) {
      await alertStranded(infusion, hosts, inherited ? 'orphans' : 'points');
    }
    return;
  }
  const reason: Reason = { rule: 'manual', label: translate('CES.Infusions.WithOrigin') };
  for (const child of childrenOf(infusion)) {
    const effect = effectOf(child);
    if (effect && hostActor(effect)?.isOwner) await finish(child, reason);
  }
  if (stranded.length) await alertStranded(infusion, hosts, 'orphans');
}

/** `points` : les points de l'origine n'ont trouvé aucune héritière. */
function alertStranded(
  { id, points, author }: Infusion,
  hosts: ActorDocument[],
  cause: 'orphans' | 'points',
): Promise<void> {
  if (!noGM()) return Promise.resolve();
  return alertNoGM({
    cause,
    key: `${cause}:${id}`,
    actors: hosts,
    data: { author: actorAt(author)?.name ?? '', points: String(points ?? 0) },
  });
}

/** L'objet part : fini, sauf si l'échange le fait revenir ailleurs. */
function onItemDeleted(item: ItemDocument, options: object, user: string): void {
  const known = !!markOf(options).infusion;
  for (const infusion of infusionsIn(item.effects)) {
    if (known) ended(infusion, options, user);
    else {
      const timer = setTimeout(() => {
        leaving.delete(infusion.id);
        ended(infusion, options, user);
      }, EXCHANGE);
      leaving.set(infusion.id, timer);
    }
  }
}

/** Le personnage part, avec ce qu'il porte ; ce qu'il a infusé ailleurs reste, sans auteur. */
function onActorGone(
  actor: ActorDocument,
  options: object,
  user: string,
  inherited: ReadonlySet<string> = new Set(),
): void {
  const authored = infusionsBy(actor);
  // La copie d'un personnage créé pour un jeton porte l'identifiant de l'original, qui continue.
  const copied = ({ id }: Infusion) => createdFor(actor) === id && !!findInfusion(id);
  const carried = carriedBy(actor).filter((each) => !inherited.has(each.id) && !copied(each));
  for (const infusion of carried) ended(infusion, options, user);
  if (!keeps(user)) return;
  for (const infusion of authored) {
    const effect = effectOf(infusion);
    if (carried.some(({ id }) => id === infusion.id) || !effect || !hostActor(effect)?.isOwner) {
      continue;
    }
    background(() => orphan(infusion, actor));
  }
}

interface Unlinked extends TokenDocument {
  actorLink?: boolean;
  delta?: { _source: { effects?: unknown[] } } | null;
}

/**
 * Un jeton non lié copié, seul ou avec sa scène, emporte ce qu'il a infusé sur lui-même ou sur un lieu : la copie en est
 * l'auteur, sous un nouvel identifiant. Ce que d'autres ont infusé sur lui reste à l'original.
 */
function onTokenCopied(token: Unlinked, options: object, user: string): void {
  if (token.actorLink || !token.delta?._source.effects?.length || !token.actor) return;
  for (const effect of token.actor.effects) {
    const infusion = effect.parent === (token.actor as unknown) ? readInfusion(effect) : null;
    if (infusion?.target === 'self' || infusion?.target === 'location') {
      onCreated(effect, options, user);
    }
  }
}

const guarded = guard('infusions');

export function watchInfusions(): void {
  const { on } = hooks();
  on('createActiveEffect', guarded(onCreated));
  on('updateActiveEffect', guarded(onUpdated));
  on(
    'deleteActiveEffect',
    guarded((effect: EffectDocument, options: object, user: string) => {
      const infusion = readInfusion(effect);
      if (infusion) ended(infusion, options, user);
    }),
  );
  on(
    'createItem',
    guarded((item: ItemDocument, options: object, user: string) => {
      for (const effect of item.effects ?? []) onCreated(effect, options, user);
    }),
  );
  on('deleteItem', guarded(onItemDeleted));
  on(
    'createActor',
    guarded((actor: ActorDocument, options: object, user: string) => {
      const effects = [
        ...actor.effects,
        ...[...actor.items].flatMap((item) => [...(item.effects ?? [])]),
      ];
      for (const effect of effects) onCreated(effect, options, user);
    }),
  );
  on('createToken', guarded(onTokenCopied));
  on(
    'createScene',
    guarded((scene: { tokens: Iterable<Unlinked> }, options: object, user: string) => {
      for (const token of scene.tokens) onTokenCopied(token, options, user);
    }),
  );
  on(
    'deleteActor',
    guarded((actor: ActorDocument, options: object, user: string) =>
      onActorGone(actor, options, user),
    ),
  );
  on(
    'deleteToken',
    guarded((token: TokenDocument & { actorLink?: boolean }, options: object, user: string) => {
      // Un jeton non lié hérite des infusions de son acteur, qui restent sur lui.
      if (token.actorLink || !token.actor) return;
      const base = game.actors!.get(token.actorId!) as unknown as ActorDocument | undefined;
      const inherited = new Set(base ? carriedBy(base).map(({ id }) => id) : []);
      onActorGone(token.actor, options, user, inherited);
    }),
  );
  // Un refus n'a pas d'effet à lire : il voyage avec l'investiture rendue.
  on(
    'updateActor',
    guarded((_actor: ActorDocument, _data: object, options: object, user: string) => {
      const { infusion: mark, reason, id } = markOf(options);
      if (mark?.change !== 'refused') return;
      announce(
        { change: 'refused', before: null, after: null, delta: mark.delta, reason: reason!, user },
        id,
      );
    }),
  );
}
