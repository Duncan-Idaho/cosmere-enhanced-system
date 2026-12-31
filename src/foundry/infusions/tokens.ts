// Le jeton qui porte son infusion (docs/api.md, § 11) : une illusion complexe, une illusion physique, un objet animé. L'un
// part avec l'autre, à 0 santé compris (règle `infusion.broken`). Seuls le MJ et qui possède l'auteur voient l'icône de
// l'infusion sur le jeton : pour les autres, rien ne le distingue.
import type { Infusion, InfusionChange, Reason, RuleRequest } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { crossing } from '../../rules/recovery';
import { hooks, isAuthor, logError, translate } from '../environment';
import { alertNoGM, noGM } from '../no-gm';
import { healthOf } from '../read';
import { registerRule, trigger } from '../rules';
import type { ActorDocument, TokenDocument } from '../types';
import { createdFor, removeCreated, removeTokens, type TokenScene, tokensOf } from './created';
import { guard, keeps } from './keeper';
import { markOf } from './operation';
import { actorAt, allInfusions, effectOf, findInfusion } from './read';
import { exclusive, finish } from './write';

const RULE = 'infusion.broken';

const worldActor = (id: string | null): ActorDocument | null =>
  (id && (game.actors!.get(id) as unknown as ActorDocument | undefined)) || null;

const created = () =>
  [...(game.actors as unknown as Iterable<ActorDocument>)].filter((actor) => createdFor(actor));

/** L'infusion que porte ce personnage, créé pour elle ; `null` : elle n'est plus, ou il en est la copie. */
function infusionOf(actor: ActorDocument, infusions?: Map<string, Infusion>): Infusion | null {
  const id = createdFor(actor);
  const infusion = id ? (infusions ? infusions.get(id) : findInfusion(id)) : null;
  return infusion?.carrier.uuid === actor.uuid ? infusion : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// À 0 santé
// ---------------------------------------------------------------------------------------------------------------------

interface HealthOptions {
  cesToken?: Record<string, number>;
}

async function shatter({ actor: uuid }: RuleRequest) {
  const actor = actorAt(uuid);
  const infusion = actor && infusionOf(actor);
  if (!actor || !infusion) return null;
  if (!game.user!.isGM) {
    await alertNoGM({
      cause: 'rule',
      key: `rule:${RULE}:${uuid}`,
      actors: [actor],
      data: { rule: translate(`CES.Rules.${RULE}.Name`) },
    });
    return null;
  }
  const label = translate(`CES.Rules.${RULE}.Done`, { actor: actor.name });
  const result = await exclusive(async () => {
    const now = infusionOf(actor);
    return now ? finish(now, { rule: RULE, label: translate(`CES.Rules.${RULE}.Name`) }) : null;
  });
  return result?.ok ? { label } : null;
}

function watchHealth(): void {
  const { on } = hooks();
  on('preUpdateActor', (actor: ActorDocument, _data: object, options: HealthOptions) => {
    if (createdFor(actor)) (options.cesToken ??= {})[actor.uuid] = healthOf(actor);
  });
  on('updateActor', (actor: ActorDocument, _data: object, options: HealthOptions, user: string) => {
    const before = options.cesToken?.[actor.uuid];
    if (before === undefined || !isAuthor(user)) return;
    if (crossing(before, healthOf(actor)) !== 'fall') return;
    const label = translate(`CES.Rules.${RULE}.Due`, { actor: actor.name });
    void trigger({ rule: RULE, actor: actor.uuid, data: {} }, label);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// L'icône
// ---------------------------------------------------------------------------------------------------------------------

interface TokenObject {
  document: TokenDocument;
  destroyed: boolean;
  renderFlags: { set(flags: object): void };
  _drawEffect(src: string, tint: null): Promise<unknown>;
}

/** Foundry montrerait l'icône d'un effet à tous : celle-ci se dessine en plus, chez qui possède le jeton. */
function drawIcon(): void {
  const { prototype } = (
    CONFIG.Token as unknown as {
      objectClass: {
        prototype: { _drawEffects(this: TokenObject, ...args: unknown[]): Promise<void> };
      };
    }
  ).objectClass;
  const original = prototype._drawEffects;
  prototype._drawEffects = async function (...args) {
    await original.apply(this, args);
    try {
      const { actor } = this.document;
      if (this.destroyed || !actor?.isOwner || !createdFor(actor)) return;
      const infusion = infusionOf(actor);
      const img = infusion && effectOf(infusion)?.img;
      if (!img) return;
      await this._drawEffect(img, null);
      if (!this.destroyed) this.renderFlags.set({ refreshEffects: true });
    } catch (error) {
      logError('infusion token icon', error);
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Le ménage
// ---------------------------------------------------------------------------------------------------------------------

/** L'infusion n'est plus : son personnage et son jeton partent. Le jeton n'est plus : elle finit. */
async function sweep(): Promise<void> {
  const actors = created();
  if (!actors.length) return;
  const infusions = new Map(allInfusions().map((infusion) => [infusion.id, infusion]));
  const over = actors.filter((actor) => !infusionOf(actor, infusions));
  const lost = actors.filter(
    (actor) => !over.includes(actor) && actor.id && !tokensOf(actor.id).length,
  );
  if (!game.user!.isGM) {
    // Le MJ les retire à son retour (`settleTokens`).
    const left = [...over, ...lost];
    if (left.length && noGM()) {
      const key = `token:${left.map(({ uuid }) => uuid).join()}`;
      await alertNoGM({ cause: 'orphans', text: 'Token.left', key, actors: left });
    }
    return;
  }
  for (const actor of over) if (worldActor(actor.id)) await removeCreated(actor);
  const gone: Reason = { rule: 'manual', label: translate('CES.Infusions.Token.Gone') };
  for (const actor of lost) {
    // Relue : la fin du premier jeton a pu finir les autres.
    const infusion = worldActor(actor.id) && infusionOf(actor);
    if (infusion) await finish(infusion, gone);
  }
}

const tidy = () =>
  void exclusive(sweep).catch((error: unknown) => logError('infusion tokens', error));

/** Passer sur une autre scène crée le jeton là-bas avant de supprimer l'ancien : le temps de l'attendre. */
const TRAVEL = 1500;

/** Un jeton de plus pour le même personnage est une copie, sauf si l'autre s'en va : elle part. */
function onTokenCopied(token: TokenDocument & { id: string }, scene: TokenScene): void {
  const actor = worldActor(token.actorId);
  if (!actor || !createdFor(actor)) return;
  setTimeout(() => {
    exclusive(async () => {
      const present = [...scene.tokens].some(({ id }) => id === token.id);
      if (!present || tokensOf(actor.id!).length < 2) return;
      await scene.deleteEmbeddedDocuments('Token', [token.id]);
    }).catch((error: unknown) => logError('infusion tokens', error));
  }, TRAVEL);
}

const guarded = guard('infusion tokens');

export function registerInfusionTokens(): void {
  registerRule(RULE, {
    central: () => true,
    applies: ({ actor: uuid }) => {
      const actor = actorAt(uuid);
      return !!actor && !!infusionOf(actor) && healthOf(actor) <= 0;
    },
    play: shatter,
  });
  watchHealth();
  drawIcon();
  const { on } = hooks();
  on(
    'createToken',
    guarded((token: TokenDocument & { id: string }, options: object, user: string) => {
      if (markOf(options).created || !keeps(user) || !game.user!.isGM) return;
      onTokenCopied(token, token.parent as unknown as TokenScene);
    }),
  );
  on(
    'createScene',
    guarded((scene: TokenScene, _options: object, user: string) => {
      if (!keeps(user) || !game.user!.isGM) return;
      for (const token of scene.tokens) onTokenCopied(token, scene);
    }),
  );
  on(
    'deleteToken',
    guarded((token: TokenDocument, _options: object, user: string) => {
      const actor = worldActor(token.actorId);
      if (actor && createdFor(actor) && keeps(user)) tidy();
    }),
  );
  on(
    'deleteScene',
    guarded((scene: TokenScene, _options: object, user: string) => {
      const ours = [...scene.tokens].some(({ actorId }) => {
        const actor = worldActor(actorId);
        return actor && createdFor(actor);
      });
      if (ours && keeps(user)) tidy();
    }),
  );
  // Copié depuis la liste du MJ : le socle, lui, marque ce qu'il crée.
  on(
    'createActor',
    guarded((actor: ActorDocument, options: object, user: string) => {
      if (createdFor(actor) && !markOf(options).infusion && keeps(user)) tidy();
    }),
  );
  // Supprimé depuis la liste du MJ : ses jetons resteraient sur la carte.
  on(
    'deleteActor',
    guarded((actor: ActorDocument, options: object, user: string) => {
      if (!createdFor(actor) || markOf(options).infusion || !keeps(user) || !game.user!.isGM)
        return;
      exclusive(() => removeTokens(actor.id!)).catch((error: unknown) =>
        logError('infusion tokens', error),
      );
    }),
  );
  on(
    `${MODULE_ID}.infusionChange`,
    guarded(({ change, before, user }: InfusionChange) => {
      if (change === 'ended' && before?.madeCarrier && keeps(user)) tidy();
    }),
  );
}

/** À l'ouverture du monde, chez le MJ actif : ce qu'une session interrompue ou sans lui a laissé. */
export function settleTokens(): void {
  if (game.users!.activeGM?.isSelf) tidy();
}
