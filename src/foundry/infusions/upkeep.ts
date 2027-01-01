// Règle `infusion.upkeep` : les infusions dépensent un point au début du tour de leur auteur ; celles d'un auteur qui n'a pas
// eu de tour dans le round (mort, passé, retiré, absent), à la fin du round. Hors rencontre, rien.
import type { Infusion, Reason, RuleRequest, StateChange } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { countRound, roundsPerPoint, type Verdict, verdictOf } from '../../infusions/upkeep';
import { ruleMode } from '../../rules/automation';
import type { RuleCall } from '../../rules/engine';
import { automation } from '../../settings/settings';
import { hooks, isAuthor, resolve, translate } from '../environment';
import { maintainLabel, maintainRequest } from '../maintain';
import { canDecide, endingIn } from '../maintained';
import { alertNoGM, noGM } from '../no-gm';
import { holder } from '../read';
import { propose, registerRule, trigger } from '../rules';
import { phaseOf, type StepContext } from '../turns';
import type { ActorDocument, CombatDocument, ItemDocument } from '../types';
import { clockOf, lastAt } from './clock';
import { offerSpending } from './later';
import {
  actorAt,
  allInfusions,
  effectOf,
  findInfusion,
  hostActor,
  infusionsBy,
  investitureOf,
  ranksOf,
} from './read';
import { nameOf } from './reinfuse';
import { exclusive, finish, owns, setPoints, trackRounds, userAt } from './write';

const RULE = 'infusion.upkeep';

/** Ce que porte la demande (docs/api.md, § 11). */
interface UpkeepData extends Record<string, unknown> {
  /** Le round qui se dépense. */
  round?: number;
  /** Les identifiants des infusions. */
  infusions: string[];
  /** Le socle ne sait pas si elle est maintenue gratuitement : à juger. */
  ask?: true;
  /** L'auteur est mort : ce qu'il maintenait gratuitement s'arrête. */
  death?: true;
  /** Une carte du socle montre le résultat de cette dépense (« Décider plus tard »). */
  reported?: true;
}

const dataIn = ({ data }: RuleRequest) => data as UpkeepData;
const isAuto = () => ruleMode(automation(), RULE) === 'auto';

const hostOf = (infusion: Infusion): ActorDocument | null => {
  const effect = effectOf(infusion);
  return effect && hostActor(effect);
};

/** Tenu ou porté par l'auteur : dans son inventaire, et équipé s'il peut l'être. Sur soi : ce qu'il porte. */
function holds({ carrier, target }: Infusion, author: ActorDocument): boolean {
  if (target === 'self') return true;
  if (carrier.type !== 'item') return false;
  const item = resolve(carrier.uuid) as unknown as ItemDocument | null;
  return !!item && holder(item)?.uuid === author.uuid && item.system.equipped !== false;
}

function judge(infusion: Infusion): Verdict {
  const author = actorAt(infusion.author);
  return verdictOf(infusion.upkeep, {
    investiture: author ? investitureOf(author).value : 0,
    dead: author?.statuses.has('dead') ?? false,
    holds: !!author && holds(infusion, author),
  });
}

function count(infusion: Infusion, combat: string, round: number, single: boolean) {
  const author = actorAt(infusion.author);
  const ranks = author ? ranksOf(author) : (skill: string) => infusion.orphan?.ranks[skill] ?? 0;
  return countRound(infusion, {
    combat,
    round,
    every: roundsPerPoint(infusion.upkeep, ranks),
    single,
  });
}

/** Au nom de qui la règle se joue : l'auteur, ou le porteur quand il n'existe plus. */
const speaker = (infusion: Infusion): ActorDocument | null =>
  actorAt(infusion.author) ?? hostOf(infusion);

/** Ce que cette demande fait à une de ses infusions, relue maintenant ; `null` : rien. */
function due(request: RuleRequest, id: string) {
  const infusion = findInfusion(id);
  // Une cible en plus finit avec l'infusion d'origine : elle ne dépense rien.
  if (!infusion || infusion.parent || speaker(infusion)?.uuid !== request.actor) return null;
  const { round, ask, death } = dataIn(request);
  const verdict = judge(infusion);
  if (death) return verdict === 'end' ? { infusion, verdict, counted: null } : null;
  const combat = game.combats!.get(request.combat ?? '') as unknown as CombatDocument | undefined;
  // Une rencontre finie ne dépense plus rien, et un round à venir ne se compte pas.
  if (!combat?.started || !Number.isInteger(round) || round! > combat.round) return null;
  if (verdict === 'free' || (verdict === 'ask' && !ask)) return null;
  const counted = count(infusion, combat.id, round!, isAuto() && !ask);
  return counted && { infusion, verdict, counted };
}

const listOf = (request: RuleRequest): string[] => {
  const { infusions } = dataIn(request);
  return Array.isArray(infusions) ? infusions : [];
};

const dues = (request: RuleRequest) => listOf(request).flatMap((id) => due(request, id) ?? []);

function allows({ request }: RuleCall, sender?: string): boolean {
  const user = userAt(sender ?? game.user!.id!);
  if (user?.isGM) return true;
  // Sans auteur, une infusion n'est plus qu'au MJ.
  return (
    owns(user, actorAt(request.actor)) &&
    // Une infusion finie depuis l’annonce ne bloque pas les autres : `due` l’ignore.
    listOf(request).every((id) => (findInfusion(id)?.author ?? request.actor) === request.actor)
  );
}

async function play(request: RuleRequest) {
  const { round, death } = dataIn(request);
  const author = actorAt(request.actor);
  const label = death ? 'CES.Infusions.EndedByDeath' : 'CES.Infusions.Spent';
  const reason: Reason = { rule: RULE, label: translate(label) };
  let purse = author ? investitureOf(author).value : 0;
  let paid = 0;
  const lines: string[] = [];
  const left: Infusion[] = [];
  for (const { infusion, verdict, counted } of dues(request)) {
    // Sans droits sur le porteur (aucun MJ connecté), elle reste due.
    if (!hostOf(infusion)?.isOwner) {
      left.push(infusion);
      continue;
    }
    const name = nameOf(infusion);
    const { points } = infusion;
    const broke = counted?.falls && (points === null ? purse < 1 : points <= 1);
    if (verdict === 'end' || broke) {
      await finish(infusion, reason);
      lines.push(translate('CES.Infusions.Over', { infusion: name }));
      continue;
    }
    const track = { progress: counted!.progress, last: lastAt(request.combat!, round!) };
    if (!counted!.falls) {
      await trackRounds(infusion, track);
    } else if (points === null) {
      await trackRounds(infusion, track);
      purse -= 1;
      paid += 1;
      lines.push(name);
    } else {
      await setPoints(infusion, points - 1, reason, track);
      lines.push(nameOf(infusion));
    }
  }
  if (author && paid) {
    // Relue : une autre écriture a pu passer pendant celles-ci.
    const { value } = investitureOf(author);
    await author.update({ 'system.resources.inv.value': Math.max(0, value - paid) });
  }
  if (left.length && noGM()) {
    await alertNoGM({
      cause: 'upkeep',
      key: `upkeep:${left.map(({ id }) => id)}`,
      actors: left.map(hostOf),
      data: { name: author?.name ?? '', infusions: left.map(nameOf).join(', ') },
    });
  }
  if (!lines.length) return null;
  const name = author?.name ?? '';
  return {
    label: translate(`CES.Rules.infusion.upkeep.${death ? 'DeathDone' : 'Done'}`, {
      name,
      infusions: lines.join(', '),
    }),
  };
}

/** Compte ce round pour ces infusions d'un même personnage. */
async function spend(
  actor: ActorDocument,
  infusions: Infusion[],
  { event, combatant }: StepContext,
  maintained: string[] = [],
): Promise<void> {
  const demand = (data: UpkeepData, key: string) => {
    const names = data.infusions.map((id) => nameOf(infusions.find((each) => each.id === id)!));
    const request: RuleRequest = {
      rule: RULE,
      actor: actor.uuid,
      combat: event.combat,
      ...(combatant ? { combatant: combatant.id } : {}),
      data,
    };
    const label = translate(`CES.Rules.infusion.upkeep.${key}`, {
      name: actor.name,
      infusions: names.join(', '),
    });
    return { request, label };
  };
  const { round, speed } = event;
  const phase = combatant && phaseOf(combatant, speed);
  const auto = isAuto();
  const wanted: string[] = [];
  const unsure: string[] = [];
  /** Ce qui se décide avant la dépense : poursuivre les siennes, réinfuser les autres. */
  const own: string[] = [];
  const external: string[] = [];
  for (const infusion of infusions) {
    const verdict = judge(infusion);
    if (infusion.parent || verdict === 'free') continue;
    const counted = count(infusion, event.combat, round, auto && verdict !== 'ask');
    if (!counted) continue;
    if (verdict === 'spend' && counted.falls) {
      (infusion.points === null ? own : external).push(infusion.id);
    }
    // En auto, un round sans point à dépenser s'écrit quand même ; en manuel, il n'y a rien à proposer.
    if (verdict === 'ask') unsure.push(...(counted.falls ? [infusion.id] : []));
    else if (auto || counted.falls || verdict === 'end') wanted.push(infusion.id);
  }
  if (wanted.length) {
    const { request, label } = demand({ round, infusions: wanted }, 'Due');
    // Même hors de portée : la fenêtre dit pourquoi rien ne se réinfuse (décision de l'humain, #89).
    const offered = auto && event.step === 'turnStart' && own.length + external.length > 0;
    if (offered && canDecide(actor) && investitureOf(actor).value > 0) {
      offerSpending(actor, { request, label, own, external, maintained, phase });
      maintained = [];
    } else {
      await trigger(request, label);
    }
  }
  if (maintained.length) {
    const { request, label } = demand({ round, infusions: [] }, 'Due');
    offerSpending(actor, { request, label, own: [], external: [], maintained, phase });
  }
  for (const id of unsure) {
    const { request, label } = demand({ round, infusions: [id], ask: true }, 'Ask');
    await propose(request, label);
  }
}

/** Par rencontre, les auteurs dont le tour a déjà réglé ce round : la fin du round ne les redemande pas. */
const settledIn = new Map<string, { round: number; authors: Set<string> }>();

const inCombat = (combat: CombatDocument) => (infusion: Infusion) =>
  clockOf(infusion.author, hostOf(infusion)?.uuid, infusion.last)?.id === combat.id;

/**
 * Les actions dont l'effet finit dans ce round, que l'auteur peut encore maintenir : à proposer dans la fenêtre, avant
 * toute fin et toute dépense. En manuel, elles sont seulement annoncées ; l'effet dure alors jusqu'à la fin de ce tour.
 */
async function maintainable(
  actor: ActorDocument,
  { event, combatant }: StepContext,
): Promise<string[]> {
  const ending = endingIn(actor, event.combat, event.round);
  const items = [...new Set(ending.map(({ origin }) => origin!))];
  if (ruleMode(automation(), 'action.maintain') === 'auto') return items;
  for (const uuid of items) {
    const item = resolve(uuid) as unknown as ItemDocument;
    const turn = { combat: event.combat, ...(combatant ? { combatant: combatant.id } : {}) };
    await propose(maintainRequest(actor, uuid, turn), maintainLabel(actor, item));
  }
  return [];
}

/** Les deux tours d'un boss sont dans le même round : seul le premier dépense. */
export async function upkeepAtTurnStart(context: StepContext): Promise<void> {
  const { event, combat, actor } = context;
  if (!actor) return;
  const maintained = await maintainable(actor, context);
  const known = settledIn.get(combat.id);
  const seen =
    known?.round === event.round ? known : { round: event.round, authors: new Set<string>() };
  settledIn.set(combat.id, seen);
  const infusions = seen.authors.has(actor.uuid) ? [] : infusionsBy(actor).filter(inCombat(combat));
  seen.authors.add(actor.uuid);
  await spend(actor, infusions, context, maintained);
}

/** Ceux qui n'ont pas eu de tour dans ce round. */
export async function upkeepAtRoundEnd(context: StepContext): Promise<void> {
  const { event, combat } = context;
  const seen = settledIn.get(combat.id);
  const groups = new Map<string, { actor: ActorDocument; infusions: Infusion[] }>();
  for (const infusion of allInfusions().filter(inCombat(combat))) {
    if (seen?.round === event.round && seen.authors.has(infusion.author)) continue;
    const actor = speaker(infusion);
    if (!actor) continue;
    const group = groups.get(actor.uuid) ?? { actor, infusions: [] };
    groups.set(actor.uuid, group);
    group.infusions.push(infusion);
  }
  for (const { actor, infusions } of groups.values()) await spend(actor, infusions, context);
}

export async function forgetUpkeep({ combat }: Pick<StepContext, 'combat'>): Promise<void> {
  settledIn.delete(combat.id);
}

/** Mort, l'auteur ne maintient plus rien gratuitement ; ce qui se paie continue. */
function onDeath({ actor: uuid, status, wasActive, isActive, user }: StateChange): void {
  if (status !== 'dead' || wasActive || !isActive || !isAuthor(user)) return;
  const actor = actorAt(uuid);
  const kept = actor
    ? infusionsBy(actor).filter((each) => !each.parent && judge(each) === 'end')
    : [];
  if (!actor || !kept.length) return;
  const data: UpkeepData = { infusions: kept.map(({ id }) => id), death: true };
  const label = translate('CES.Rules.infusion.upkeep.DeathDue', {
    name: actor.name,
    infusions: kept.map(nameOf).join(', '),
  });
  void trigger({ rule: RULE, actor: uuid, data }, label);
}

export function registerInfusionUpkeep(): void {
  registerRule(RULE, {
    allows,
    applies: (request) => dues(request).length > 0,
    reach: (request) =>
      listOf(request).flatMap((id) => {
        const infusion = findInfusion(id);
        return (infusion && hostOf(infusion)?.uuid) ?? [];
      }),
    play: (request) => exclusive(() => play(request)),
  });
  hooks().on(`${MODULE_ID}.stateChange`, onDeath);
}
