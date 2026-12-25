// Ce qu'il faut pour utiliser une action (`requires`, docs/api.md, § 7) : sinon l'usage est refusé, avec un
// avertissement, et `usable` dit la même chose sans utiliser l'action.
import type { ActionRule, UsableAnswer } from '../api/types';
import { unmetRequirement } from '../rules/action-use';
import { catalogApi } from './catalog';
import { config, hooks, translate } from './environment';
import { summarize } from './read';
import type { ActorDocument, ItemDocument } from './types';

export const statusName = (id: string) =>
  translate([...config().statusEffects].find((status) => status.id === id)?.name ?? id);

const skillName = (id: string) => {
  const { skills } = config().COSMERE as unknown as { skills: Record<string, { label: string }> };
  return translate(skills[id]?.label ?? id);
};

/** La phrase qui refuse l'usage de cet objet à ce personnage, ou `null`. */
export function refusal(actor: ActorDocument, item: ItemDocument): string | null {
  const rule = catalogApi.find(item as never) as ActionRule | null;
  if (!rule?.requires) return null;
  const unmet = unmetRequirement(rule, {
    has: (status) => summarize(actor, status).active,
    rank: (skill) => actor.system.skills?.[skill]?.rank ?? 0,
  });
  if (!unmet) return null;
  return unmet.kind === 'skillRank'
    ? translate('CES.Requires.skillRank', {
        name: actor.name,
        min: String(unmet.min),
        skill: skillName(unmet.skill),
      })
    : translate(`CES.Requires.${unmet.kind}`, {
        name: actor.name,
        status: statusName(unmet.status),
      });
}

export function usableByRequirements(actor: ActorDocument, item: ItemDocument): UsableAnswer {
  const label = refusal(actor, item);
  return label
    ? { allowed: false, by: { source: { uuid: item.uuid, label: item.name }, label } }
    : { allowed: true, by: null };
}

export function registerRequirements(): void {
  hooks().on('cosmere-rpg.preUseItem', ((
    item: ItemDocument & { actor?: ActorDocument | null },
    { actor = item.actor }: { actor?: ActorDocument | null } = {},
  ) => {
    const label = actor && refusal(actor, item);
    if (!label) return true;
    ui.notifications!.warn(label);
    return false;
  }) as (...args: never[]) => void);
}
