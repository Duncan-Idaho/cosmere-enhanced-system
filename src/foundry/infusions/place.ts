// Règle `infusion.place` : l'infusion que dit une action, à son usage. Le système a déjà pris l'investiture ; une trace sur
// l'auteur la garde jusqu'à ce que la pose soit faite, ou refusée et l'investiture rendue. Une demande ne se règle qu'une
// fois.
import type {
  ActionRule,
  InfusionInto,
  InfusionRule,
  PendingInfusion,
  RuleRequest,
  TalentAmount,
} from '../../api/types';
import { MODULE_ID } from '../../constants';
import { talentAmount } from '../../infusions/data';
import { aim, paidInvestiture, placement } from '../../infusions/placement';
import { ruleMode } from '../../rules/automation';
import type { RuleCall } from '../../rules/engine';
import { automation } from '../../settings/settings';
import { catalogApi } from '../catalog';
import { actorOf, hooks, logError, resolve, translate } from '../environment';
import { alertNoGM, noGM } from '../no-gm';
import { play, propose, registerRule } from '../rules';
import { combatFor, seatsOf } from '../start';
import { surgeOf } from '../surge-actions';
import { hasTalent } from '../talents';
import type { ActorDocument, ItemDocument } from '../types';
import { designFigures } from './figure';
import { pendingOf, ranksOf } from './read';
import { placeRegion, sideFor } from './region';
import { offerTile } from './tiles';
import { exclusive, hostOf, infuse, owns, refund, refunded, takePending, userAt } from './write';

const RULE = 'infusion.place';

/** Ce que porte la demande (docs/api.md, § 11). Qui accepte peut changer `into`. */
interface PlaceData extends Record<string, unknown> {
  request: string;
  item: string;
  points: number;
  surge: string;
  into?: InfusionInto;
  /** Les cibles en plus : des personnages, ou des jetons à créer. */
  more: InfusionInto[];
  /** Les personnages visés à l'usage : quand `into` manque, de quoi proposer. */
  targets: string[];
  /** L'action fait un test : à juger avant d'accepter. */
  test: boolean;
}

const dataIn = ({ data }: RuleRequest) => data as PlaceData;

const itemAt = (uuid: string) => {
  const found = resolve(uuid) as unknown as ItemDocument | null;
  return found?.documentName === 'Item' ? found : null;
};

const infusesOf = (item: ItemDocument | null): InfusionRule | null =>
  (item && (catalogApi.find(item as never) as ActionRule | null)?.infuses) ?? null;

const testOf = (item: ItemDocument | null) => item?.system.activation?.type === 'skill_test';

type User = ReturnType<typeof userAt>;

/** Posée tout de suite, ou en attente d'un accord : pour cet utilisateur, d'après l'action et non d'après la demande. */
function decide(request: RuleRequest, user: User): 'play' | 'due' {
  const { item, into } = dataIn(request);
  const host = hostOf(into, actorOf(request.actor));
  return placement({
    mode: ruleMode(automation(), RULE),
    test: testOf(itemAt(item)),
    owned: host && owns(user, host.actor),
  });
}

function allows({ type, request }: RuleCall, sender?: string): boolean {
  const user = sender === undefined ? (game.user as unknown as User) : userAt(sender);
  const author = actorOf(request.actor);
  // Accepter : à qui possède la cible, ou au MJ.
  if (type === 'run') {
    const host = hostOf(dataIn(request).into, author);
    return !!host && owns(user, host.actor);
  }
  return owns(user, author) && (type !== 'play' || decide(request, user) === 'play');
}

/** Refuse une pose déjà détachée de sa trace, et dit pourquoi. */
async function giveBack(author: ActorDocument, trace: PendingInfusion) {
  ui.notifications!.warn(translate('CES.Infusions.Failed', { name: author.name }));
  await refund(author, trace);
  return null;
}

const amountFor = (author: ActorDocument, amount: TalentAmount, without: number) =>
  talentAmount(amount, ranksOf(author), hasTalent(author), without);

/** `refused` : investiture rendue ; `more` : des cibles en plus sont laissées. */
const alertPlacement = (
  kind: 'refused' | 'more' | 'token',
  request: string,
  author: ActorDocument,
  targets: ActorDocument[],
) =>
  alertNoGM({
    cause: 'placement',
    key: `placement:${request}:${kind}`,
    actors: targets,
    lines: [translate(`CES.NoGM.Placement.${kind}`, { name: author.name })],
  });

async function place(request: RuleRequest) {
  const author = actorOf(request.actor);
  const { request: id, into, more, surge } = dataIn(request);
  const host = hostOf(into, author);
  // Sans cible, ou sans droits sur elle, la demande reste en attente.
  if (!host?.actor.isOwner || !author.isOwner || (host.token && !game.user!.isGM)) return null;
  const trace = await takePending(author, id);
  if (!trace) return null;
  const item = itemAt(trace.item);
  const rule = infusesOf(item) ?? { surge, into: [] };
  const reason = { rule: RULE, label: item?.name, item: trace.item } as const;
  const common = { surge: rule.surge, origin: trace.item, reason };
  const main = await infuse(author, host, { ...common, points: trace.points, into: into! }).catch(
    (error: unknown) => {
      logError('infusion', error);
      return null;
    },
  );
  if (!main?.ok) return giveBack(author, trace);
  const parent = main.change.after!.id;
  const allowed = rule.more ? amountFor(author, rule.more, 0) : 0;
  const left: ActorDocument[] = [];
  for (const target of (Array.isArray(more) ? more : []).slice(0, allowed)) {
    const other = hostOf(target, author);
    if (other?.actor.isOwner) await infuse(author, other, { ...common, into: target, parent });
    else if (other) left.push(other.actor);
  }
  if (left.length) await alertPlacement('more', id, author, left);
  const placed = main.change.after!;
  const { carrier, location } = placed;
  // Sans l'attendre : l'infusion est posée, son image se choisit ensuite.
  if (rule.tile && placed.target === 'location' && !placed.zone) offerTile(author, placed);
  return {
    label: translate('CES.Infusions.Done', {
      name: author.name,
      target: location ?? carrier.name,
    }),
  };
}

/** L'investiture part après l'annonce de l'usage, sans être attendue : vrai une fois partie, faux si elle ne part pas. */
const spent = (actor: ActorDocument): Promise<boolean> =>
  new Promise((resolve) => {
    const id = hooks().on('updateActor', (updated: ActorDocument, changed: object) => {
      if (updated.uuid !== actor.uuid) return;
      if (foundry.utils.getProperty(changed, 'system.resources.inv.value') === undefined) return;
      done(true);
    });
    const timer = setTimeout(() => done(false), 10_000);
    function done(result: boolean) {
      clearTimeout(timer);
      Hooks.off('updateActor', id);
      resolve(result);
    }
  });

/** En combat, infuser plusieurs personnages demande un talent (Group Flight) : le socle le dit, sans refuser. */
function warnGroup(
  item: ItemDocument,
  author: ActorDocument,
  rule: InfusionRule,
  more: string[],
): void {
  const talent = surgeOf(item)?.inCombat;
  if (!talent || !more.length || !rule.more || hasTalent(author)(talent)) return;
  const combat = combatFor(author);
  if (!combat || !seatsOf(combat, author.uuid).length || !amountFor(author, rule.more, 0)) return;
  ui.notifications!.warn(translate('CES.Infusions.GroupInCombat', { item: item.name }));
}

interface UseOptions {
  consumeResponse?: Parameters<typeof paidInvestiture>[0];
}

async function begin(
  item: ItemDocument,
  author: ActorDocument,
  rule: InfusionRule,
  paid: { points: number; done: Promise<boolean> },
  targets: string[],
): Promise<void> {
  // Avec un jeton à créer, le personnage visé n'est que son modèle.
  const { into, more } = rule.token ? { more: [] } : aim(rule.into, targets, author.uuid);
  const spent = paid.points && (await paid.done) ? paid.points : 0;
  // Sur soi, l'infusion n'a pas de points : seul son premier round se paie à la pose.
  const limit = into === 'self' ? 1 : rule.max ? amountFor(author, rule.max, 1) : Infinity;
  const points = Math.min(spent, Math.max(1, limit));
  if (!points && into !== 'self') {
    ui.notifications!.warn(translate('CES.Infusions.NothingPaid', { item: item.name }));
    return;
  }
  warnGroup(item, author, rule, more);
  const request = foundry.utils.randomID();
  const trace: PendingInfusion = { points, item: item.uuid };
  const excess = spent - points;
  await author.update({
    [`flags.${MODULE_ID}.pending.${request}`]: trace,
    ...(excess ? refunded(author, excess) : {}),
  });
  if (excess) {
    const data = { item: item.name, points: String(excess) };
    ui.notifications!.info(translate('CES.Infusions.Excess', data));
  }
  let figures: InfusionInto[] = [];
  if (rule.token) {
    const absent = noGM();
    const most = 1 + (rule.more ? amountFor(author, rule.more, 0) : 0);
    if (!absent) figures = await designFigures(author, item, rule, most);
    if (!figures.length) {
      // Sans jeton, rien ne porterait l'infusion : renoncer rend l'investiture.
      await exclusive(async () => {
        if (pendingOf(author)[request]) await refund(author, trace, request);
      });
      if (absent) await alertPlacement('token', request, author, [author]);
      return;
    }
  }
  // Un lieu, en Foundry 14 : l'auteur place la zone. S'il y renonce, le lieu reste à dire, comme en Foundry 13.
  const region =
    !into && rule.zone
      ? await placeRegion({
          name: item.name,
          author,
          feet: sideFor(rule, ranksOf(author)),
          request,
        })
      : null;
  const placed: InfusionInto | undefined = region
    ? { location: item.name, zone: region.uuid }
    : !into && rule.tile
      ? { location: item.name }
      : (figures[0] ?? into);
  const data: PlaceData = {
    request,
    item: item.uuid,
    points,
    surge: rule.surge,
    ...(placed ? { into: placed } : {}),
    more: rule.token ? figures.slice(1) : more,
    targets,
    test: testOf(item),
  };
  const asked: RuleRequest = { rule: RULE, actor: author.uuid, data };
  const host = hostOf(placed, author);
  if (host && !host.actor.isOwner && !game.users!.activeGM) {
    await exclusive(async () => {
      if (pendingOf(author)[request]) await refund(author, trace, request);
    });
    await alertPlacement('refused', request, author, [host.actor]);
    return;
  }
  const label = translate('CES.Infusions.Due', {
    name: author.name,
    target: !host || host.target === 'self' ? '—' : host.actor.name,
  });
  const user = game.user as unknown as User;
  await (decide(asked, user) === 'play' ? play(asked, label) : propose(asked, label));
}

export function registerInfusionPlace(): void {
  registerRule(RULE, {
    allows,
    applies: ({ actor, data }) => String(data.request) in pendingOf(actorOf(actor)),
    central: ({ data }) => typeof data.into === 'object' && !!data.into && 'token' in data.into,
    reach: (request) => {
      const author = actorOf(request.actor);
      const { into, more } = dataIn(request);
      const hosts = [into, ...(infusesOf(itemAt(dataIn(request).item))?.more ? more : [])];
      return hosts.flatMap((each) => hostOf(each, author)?.actor.uuid ?? []);
    },
    play: (request) => exclusive(() => place(request)),
  });
  hooks().on(
    'cosmere-rpg.useItem',
    (item: ItemDocument & { actor?: ActorDocument | null }, options: UseOptions) => {
      const { actor } = item;
      const rule = infusesOf(item);
      if (!actor || !rule) return;
      const points = paidInvestiture(options?.consumeResponse);
      const targets = [...game.user!.targets].flatMap((token) => {
        const target = token.actor as unknown as ActorDocument | null;
        return target ? [target.uuid] : [];
      });
      // L'écoute de la dépense commence ici, avant qu'elle n'arrive.
      const paid = { points, done: points ? spent(actor) : Promise.resolve(false) };
      begin(item, actor, rule, paid, targets).catch((error: unknown) =>
        logError('infusion', error),
      );
    },
  );
}
