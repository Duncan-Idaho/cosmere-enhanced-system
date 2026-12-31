// Règle `infusion.zone` (docs/api.md, § 11), Foundry 14 : ce que la zone d'une infusion fait à qui y entre, et la vie de la
// région avec son infusion. Le socle n'a pas de comportement de région à son type : il lit l'entrée d'un jeton dans ce que
// Foundry en dit (`_regions`). Un seul client tient le ménage : le MJ actif, sinon qui a fait le geste.
import type {
  ActionRule,
  EffectApplication,
  EffectTemplate,
  Infusion,
  InfusionChange,
  InfusionResult,
  Reason,
  RuleRequest,
} from '../../api/types';
import { MODULE_ID } from '../../constants';
import { catches, enteredRegions, regionFate } from '../../infusions/zones';
import { ruleMode } from '../../rules/automation';
import type { RuleCall } from '../../rules/engine';
import { automation } from '../../settings/settings';
import { idFor } from '../action-apply';
import { collectChanges } from '../announce';
import { catalogApi, usedEffects } from '../catalog';
import {
  actorOf,
  config,
  generation,
  hooks,
  isAuthor,
  logError,
  resolve,
  translate,
} from '../environment';
import { alertNoGM, noGM } from '../no-gm';
import { holder } from '../read';
import { propose, registerRule, trigger } from '../rules';
import { standsFor } from '../talents';
import type { ActorDocument, EffectDocument, ItemDocument } from '../types';
import { bodyOf, described } from './body';
import {
  actorAt,
  allInfusions,
  effectOf,
  findInfusion,
  hostActor,
  pendingOf,
  ranksOf,
} from './read';
import {
  hasZones,
  placeRegion,
  regionAt,
  sideFor,
  tokensIn,
  zoneFlags,
  type RegionDocument,
  type ZoneScene,
  type ZoneToken,
} from './region';
import { exclusive, finish, owns, request as ask, userAt } from './write';

const RULE = 'infusion.zone';

/** Ce que porte la demande (docs/api.md, § 11). */
interface ZoneData extends Record<string, unknown> {
  /** L'identifiant de l'infusion. */
  infusion: string;
  /** UUID du jeton entré. */
  token: string;
  /** Le rang de l'effet dans les `applies` de l'action. */
  effect: number;
  /** Le test à juger avant de jouer la règle. */
  test?: NonNullable<EffectApplication['test']>;
}

const dataIn = ({ data }: RuleRequest) => data as ZoneData;

type Rule = ActionRule & { from: string };

/** L'action d'où vient l'infusion, et ce qu'elle dit. */
function sourceOf(infusion: Infusion): { item: ItemDocument; rule: Rule } | null {
  const origin = effectOf(infusion)?.origin;
  const item = origin ? (resolve(origin) as unknown as ItemDocument | null) : null;
  if (item?.documentName !== 'Item') return null;
  const rule = catalogApi.find(item as never) as Rule | null;
  return rule && { item, rule };
}

/** Les effets que la zone pose à qui entre, avec leur rang ; certains dépendent des talents de l'auteur. */
function enterEffects(infusion: Infusion): { index: number; template: EffectTemplate }[] {
  const author = actorAt(infusion.author);
  return (sourceOf(infusion)?.rule.applies ?? []).flatMap((template, index) =>
    template.on === 'enter' && standsFor(template, author) ? [{ index, template }] : [],
  );
}

const fromOf = (effect: EffectDocument): string | undefined =>
  (effect.flags?.[MODULE_ID]?.from as { infusion?: string } | undefined)?.infusion;

/** Tout ce qu'il faut pour poser l'effet ; `null` : il n'a plus lieu d'être. */
function planOf(request: RuleRequest) {
  const { infusion: id, token: uuid, effect: index } = dataIn(request);
  const infusion = findInfusion(String(id));
  const region = regionAt(infusion?.zone);
  const token = resolve(String(uuid)) as unknown as ZoneToken | null;
  const source = infusion && sourceOf(infusion);
  const template = source?.rule.applies?.[index];
  if (!infusion || !region || !source || template?.on !== 'enter') return null;
  if (token?.documentName !== 'Token' || token.parent !== (region.parent as unknown)) return null;
  // Sorti entre-temps : la zone ne le tient plus.
  if (!token.testInsideRegion(region)) return null;
  const victim = actorOf(request.actor);
  const stored = source.rule.from === 'item' ? usedEffects(source.item)[index] : undefined;
  const statuses = stored ? [...stored.statuses] : template.status ? [template.status] : [];
  const entrant = {
    actor: victim.uuid,
    // Un effet posé après un test n'est pas tenu par la zone : chaque entrée le redemande.
    held: !template.test && [...victim.effects].some((effect) => fromOf(effect) === infusion.id),
    immune: statuses.some((status) => victim.system.immunities?.condition?.[status]),
  };
  if (!catches(infusion.author, entrant)) return null;
  return { infusion, region, victim, template, stored, ...source };
}

const statusName = (status: string | undefined): string => {
  const found = status && [...config().statusEffects].find(({ id }) => id === status);
  return found ? translate(found.name) : '';
};

async function play(request: RuleRequest) {
  const plan = planOf(request);
  if (!plan) return null;
  const { infusion, region, victim, template, stored, item } = plan;
  const body = stored ? bodyOf(stored.toObject() as never) : await described(template);
  const [status, ...others] = body.statuses;
  const name =
    stored?.name ??
    translate('CES.Infusions.Zone.Held', { state: statusName(status), zone: item.name });
  const flags = {
    ...body.flags,
    rule: RULE,
    // Le test raté a ses suites, que la fin de la zone ne défait pas (être à terre).
    ...(template.test ? {} : { from: { infusion: infusion.id } }),
  };
  const data = {
    name,
    img: stored?.img ?? item.img,
    origin: item.uuid,
    transfer: false,
    statuses: body.statuses,
    ...(body.changes.length
      ? generation() < 14
        ? { changes: body.changes }
        : { system: { changes: body.changes } }
      : {}),
    ...(body.description ? { description: body.description } : {}),
    ...(status && !others.length
      ? { _id: idFor(victim, status as never) ?? foundry.utils.randomID() }
      : {}),
    flags: { [MODULE_ID]: flags },
  };
  const reason: Reason = { rule: RULE, label: region.name, item: item.uuid };
  const changes = await collectChanges(reason, (operation) =>
    victim.createEmbeddedDocuments('ActiveEffect', [data], { ...operation, keepId: '_id' in data }),
  );
  return {
    label: translate('CES.Infusions.Zone.Caught', { name: victim.name, zone: region.name }),
    changes,
  };
}

function allows({ request }: RuleCall, sender?: string): boolean {
  const user = sender === undefined ? (game.user as never) : userAt(sender);
  const infusion = findInfusion(String(dataIn(request).infusion));
  return owns(user, actorOf(request.actor)) || owns(user, infusion && actorAt(infusion.author));
}

// ---------------------------------------------------------------------------------------------------------------------
// Entrer
// ---------------------------------------------------------------------------------------------------------------------

/** Le jeton est dans la zone : une demande par effet. Vrai : en auto, l'un d'eux le retient. */
function enter(region: RegionDocument, token: ZoneToken): boolean {
  const id = zoneFlags(region).infusion;
  const infusion = id ? findInfusion(id) : null;
  const victim = token.actor;
  if (!infusion || infusion.zone !== region.uuid || !victim) return false;
  let stops = false;
  for (const { index, template } of enterEffects(infusion)) {
    const data: ZoneData = {
      infusion: infusion.id,
      token: token.uuid,
      effect: index,
      ...(template.test ? { test: template.test } : {}),
    };
    const request: RuleRequest = { rule: RULE, actor: victim.uuid, data };
    if (!planOf(request)) continue;
    const names = { name: victim.name, zone: region.name };
    const asked = template.test
      ? propose(request, translate('CES.Infusions.Zone.Test', names))
      : trigger(request, translate('CES.Infusions.Zone.Due', names));
    asked.catch((error: unknown) => logError('infusion zone', error));
    stops ||= !template.test && ruleMode(automation(), RULE) === 'auto';
  }
  return stops;
}

interface TokenOperation {
  _priorRegions?: Record<string, string[] | undefined>;
}

function onTokenMoved(
  token: ZoneToken,
  _changed: object,
  options: TokenOperation,
  user: string,
): void {
  const prior = options._priorRegions?.[token.id];
  if (!prior || !isAuthor(user) || !token.parent) return;
  const scene = token.parent as unknown as ZoneScene;
  let stops = false;
  for (const id of enteredRegions(prior, token._source._regions ?? [])) {
    const region = scene.regions.get(id);
    if (region && enter(region, token)) stops = true;
  }
  // Pris au bord : le reste du déplacement n'a pas lieu.
  if (stops) token.stopMovement();
}

// ---------------------------------------------------------------------------------------------------------------------
// Le ménage
// ---------------------------------------------------------------------------------------------------------------------

const keeps = (user: string): boolean => {
  const gm = game.users!.activeGM;
  return gm ? gm.isSelf : isAuthor(user);
};

const scenes = () => [...(game.scenes as unknown as Iterable<ZoneScene>)];

/** Les personnages qui peuvent porter l'effet d'une zone : ceux du monde, et les jetons non liés qui ont leurs propres effets. */
function* bearers(): Generator<ActorDocument> {
  yield* game.actors as unknown as Iterable<ActorDocument>;
  interface Unlinked {
    actorLink?: boolean;
    delta?: { _source: { effects?: unknown[] } } | null;
    actor: ActorDocument | null;
  }
  for (const { tokens } of scenes()) {
    for (const token of tokens as unknown as Iterable<Unlinked>) {
      if (!token.actorLink && token.delta?._source.effects?.length && token.actor)
        yield token.actor;
    }
  }
}

/** Le MJ donne à la zone un comportement de Foundry, vide : sans lui, Foundry ne coupe pas un déplacement à son bord. */
async function watchBorder(region: RegionDocument, infusion: Infusion): Promise<void> {
  if (!game.user!.isGM || region.behaviors.size || !enterEffects(infusion).length) return;
  const name = translate('CES.Infusions.Zone.Behavior');
  await region.createEmbeddedDocuments('RegionBehavior', [
    { type: 'applyActiveEffect', name, system: { effects: [] } },
  ]);
}

async function sweep(): Promise<void> {
  if (!hasZones()) return;
  const infusions = allInfusions();
  const byId = new Map(infusions.map((infusion) => [infusion.id, infusion]));

  for (const scene of scenes()) {
    for (const region of [...scene.regions]) {
      const { infusion: id, pending } = zoneFlags(region);
      if (!id && !pending) continue;
      const author = pending ? actorAt(pending.author) : null;
      const fate = regionFate({
        uuid: region.uuid,
        infusion: id,
        zone: id ? (byId.has(id) ? byId.get(id)!.zone : null) : undefined,
        // Entre la pose et le lien, l'infusion nomme déjà la région.
        awaited:
          infusions.some(({ zone }) => zone === region.uuid) ||
          !!(author && pending && pending.request in pendingOf(author)),
      });
      if (fate === 'keep') {
        if (id) await watchBorder(region, byId.get(id)!);
      } else if (region.isOwner) await region.delete();
    }
  }

  // La région n'est plus : l'infusion finit.
  const gone: Reason = { rule: 'manual', label: translate('CES.Infusions.Zone.Gone') };
  for (const infusion of infusions) {
    if (!infusion.zone || regionAt(infusion.zone)) continue;
    const effect = effectOf(infusion);
    if (effect && hostActor(effect)?.isOwner) await finish(infusion, gone);
    byId.delete(infusion.id);
  }

  // Les effets donnés par une zone finissent avec elle. La copie d'une scène emporte ceux de ses jetons non liés.
  const stranded: ActorDocument[] = [];
  let author = '';
  for (const actor of bearers()) {
    const over = [...actor.effects].filter((effect) => {
      const from = fromOf(effect);
      if (!from || effect.parent !== (actor as unknown)) return false;
      const region = regionAt(byId.get(from)?.zone);
      return !region || (actor.isToken && actor.token?.parent !== (region.parent as unknown));
    });
    if (!over.length) continue;
    if (actor.isOwner) {
      const ids = over.map(({ id }) => id);
      await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
    } else {
      stranded.push(actor);
      const item = over[0]!.origin ? (resolve(over[0]!.origin) as unknown as ItemDocument) : null;
      author ||= (item?.documentName === 'Item' && holder(item)?.name) || '';
    }
  }
  if (stranded.length && noGM()) {
    await alertNoGM({
      cause: 'orphans',
      key: `zone:${stranded.map(({ uuid }) => uuid).join()}`,
      actors: stranded,
      data: { author, points: '0' },
    });
  }
}

const tidy = () =>
  void exclusive(sweep).catch((error: unknown) => logError('infusion zones', error));

const guarded =
  <T extends unknown[]>(task: (...args: T) => void) =>
  (...args: T): void => {
    try {
      task(...args);
    } catch (error) {
      logError('infusion zones', error);
    }
  };

const marked = (region: RegionDocument): boolean => {
  const { infusion, pending } = zoneFlags(region);
  return !!infusion || !!pending;
};

export function registerInfusionZones(): void {
  registerRule(RULE, { allows, applies: (request) => !!planOf(request), play });
  const { on } = hooks();
  on('updateToken', guarded(onTokenMoved));
  on(
    'updateRegion',
    guarded((region: RegionDocument, changed: object, _options: object, user: string) => {
      const linked = foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.infusion`);
      // La zone apparaît, ou le MJ la déplace ou l'agrandit : qui s'y trouve est pris.
      const reshaped = 'shapes' in changed || 'elevation' in changed;
      if (!linked && !(reshaped && zoneFlags(region).infusion)) return;
      if (isAuthor(user)) for (const token of tokensIn(region)) enter(region, token);
      if (linked && keeps(user)) tidy();
    }),
  );
  for (const hook of ['createRegion', 'deleteRegion']) {
    on(
      hook,
      guarded((region: RegionDocument, _options: object, user: string) => {
        if (marked(region) && keeps(user)) tidy();
      }),
    );
  }
  for (const hook of ['createScene', 'deleteScene']) {
    on(
      hook,
      guarded((_scene: object, _options: object, user: string) => {
        if (hasZones() && keeps(user)) tidy();
      }),
    );
  }
  // L'ancien porteur d'une infusion déplacée part sans annonce : sa zone part ici.
  on(
    'deleteActiveEffect',
    guarded((effect: EffectDocument, _options: object, user: string) => {
      const data = effect.flags?.[MODULE_ID]?.infusion as { zone?: string } | undefined;
      if (data?.zone && keeps(user)) tidy();
    }),
  );
  on(
    `${MODULE_ID}.infusionChange`,
    guarded(({ change, user }: InfusionChange) => {
      if (['ended', 'moved', 'refused'].includes(change) && keeps(user)) tidy();
    }),
  );
}

/**
 * L'auteur dit sur la carte où est une infusion de lieu qui n'a pas de région : sa zone si l'action en a une, sinon un
 * repère d'une case. `null` : il y a renoncé.
 */
export async function placeMark(
  author: ActorDocument,
  infusion: Infusion,
): Promise<InfusionResult | null> {
  const source = sourceOf(infusion);
  const zone = source?.rule.infuses?.zone;
  const region = await placeRegion({
    name: source?.item.name ?? infusion.location ?? translate('CES.Infusions.Name'),
    author,
    ...(zone ? { feet: sideFor(source.rule.infuses!, ranksOf(author)) } : {}),
  });
  if (!region) return null;
  const into = { location: infusion.location ?? region.name, zone: region.uuid };
  const result = await ask({ type: 'move', id: infusion.id, into });
  if (!result.ok && region.isOwner) await region.delete();
  return result;
}

/** À l'ouverture du monde, chez le MJ actif : ce qu'une session interrompue a laissé. */
export function settleZones(): void {
  if (game.users!.activeGM?.isSelf) tidy();
}
