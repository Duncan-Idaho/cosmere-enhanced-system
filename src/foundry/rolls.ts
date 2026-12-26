// Un jet précis, lu dans les documents, puis résolu par les règles (`rolls/resolve`).
import type { CostModifier, RollContext, RollsApi } from '../api/types';
import { mentionsRange, writtenReach } from '../positions/geometry';
import { resolveRoll, type RollSubject, type Target } from '../rolls/resolve';
import { actorOf, config, resolve } from './environment';
import { distanceBetween, reachOf, tokenOf } from './positions';
import { actorData } from './prepare';
import type { ItemDocument, TokenDocument } from './types';

/** L'attaque à mains nues est une action sans arme. */
const UNARMED = ['unarmed-attack', 'strike-unarmed'];

/** Une arme, ou une action qui inflige des dégâts : un soin n'est pas une attaque. */
export function isAttack({ type, system }: ItemDocument): boolean {
  if (system.damage?.type === 'heal') return false;
  return type === 'weapon' || !!system.damage?.formula;
}

function attackType(item: ItemDocument): RollSubject['attack'] {
  if (!isAttack(item)) return null;
  if (UNARMED.includes(item.system.id ?? '')) return 'melee';
  const weapon = item.parent?.documentName === 'Item' ? item.parent : null;
  const type = weapon?.system.attack?.type ?? item.system.attack?.type;
  return type === 'melee' || type === 'ranged' ? type : 'unknown';
}

const skills = () =>
  (config().COSMERE as unknown as { skills: Record<string, { attribute?: string } | undefined> })
    .skills;

function subjectOf(context: RollContext, item: ItemDocument | null): RollSubject {
  const skill = context.skill ?? item?.system.skillTest?.resolvedSkill ?? null;
  const attack = item ? attackType(item) : null;
  const text = item?.system.description?.value ?? '';
  return {
    skill,
    attribute: context.attribute ?? (skill ? (skills()[skill]?.attribute ?? null) : null),
    attack,
    item: item?.system.id ?? null,
    opportunity: item?.system.skillTest?.opportunity ?? null,
    doubtful: attack === 'unknown' && mentionsRange(text) && writtenReach(text) === null,
  };
}

function resolveContext(context: RollContext) {
  const actor = actorOf(context.actor);
  const item = context.item ? (resolve(context.item) as unknown as ItemDocument | null) : null;
  const token = context.token ? tokenOf(context.token) : tokenOf(actor.uuid);
  const reach = reachOf(actor, item);
  const targets = (context.targets ?? []).map((ref): Target => {
    const found = resolve(ref) as unknown as TokenDocument | null;
    const target = found?.documentName === 'Token' ? found : tokenOf(ref);
    return {
      uuid: target?.uuid ?? actorOf(ref).uuid,
      grants: actorData(actorOf(ref)).grants,
      hidden: target?.hidden ?? false,
      // Sans jeton, l'attaquant n'a pas de place à mesurer : qui l'attaque au corps à corps est tenu à portée.
      inReach: target ? !token || distanceBetween(token, target) <= reach : null,
    };
  });
  return resolveRoll(actorData(actor).rolls, subjectOf(context, item), targets);
}

/** Les changements de coût d'une action, les derniers (`last`) en fin. */
function costsOf(actorRef: RollContext['actor'], itemRef: RollContext['actor']): CostModifier[] {
  const id = (resolve(itemRef) as unknown as ItemDocument | null)?.system.id;
  return actorData(actorOf(actorRef))
    .costs.filter(({ items }) => !items || (!!id && items.includes(id)))
    .sort((a, b) => Number(!!a.last) - Number(!!b.last));
}

export const rolls: RollsApi = { resolve: resolveContext, costs: costsOf };
