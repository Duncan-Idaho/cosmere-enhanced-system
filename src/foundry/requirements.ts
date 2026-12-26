// Ce qu'il faut pour utiliser une action (`requires`, docs/api.md, § 7) : sinon l'usage est refusé, avec un
// avertissement, et `usable` dit la même chose sans utiliser l'action.
import type { ActionRule, StatusId, UsableAnswer } from '../api/types';
import { MODULE_ID } from '../constants';
import { unmetRequirement, unmetTarget } from '../rules/action-use';
import { catalogApi } from './catalog';
import { config, hooks, translate } from './environment';
import { summarize } from './read';
import type { ActorDocument, ItemDocument } from './types';
import { usable } from './usable';

/** Le réglage qui refuse aussi ce qu'un état interdit (Unconscious) ; coupé, seul `requires` refuse. */
const REFUSE_FORBIDDEN = 'refuseForbidden';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.refuseForbidden': boolean;
  }
}

/** La phrase qui refuse, au réglage, une action qu'un état interdit, ou `null`. */
function forbidden(actor: ActorDocument, item: ItemDocument): string | null {
  if (!game.settings!.get(MODULE_ID, REFUSE_FORBIDDEN)) return null;
  const { allowed, by } = usable(actor, item);
  return allowed
    ? null
    : translate('CES.Requires.forbidden', { name: actor.name, reason: by!.label });
}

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

/** La phrase qui refuse l'usage à cause des cibles de ce client, ou `null`. */
function targetRefusal(item: ItemDocument): string | null {
  const rule = catalogApi.find(item as never) as ActionRule | null;
  const targets = [...game.user!.targets].flatMap(({ name, actor }) =>
    actor
      ? [
          {
            name,
            has: (status: StatusId) => summarize(actor as unknown as ActorDocument, status).active,
          },
        ]
      : [],
  );
  const unmet = rule && unmetTarget(rule, targets);
  if (!unmet) return null;
  if (unmet === 'none') return translate('CES.Requires.noTarget', { item: item.name });
  return translate(unmet.kind === 'has' ? 'CES.Requires.has' : 'CES.Requires.targetLacks', {
    name: unmet.target.name,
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
  game.settings!.register(MODULE_ID, REFUSE_FORBIDDEN, {
    name: 'CES.RefuseForbidden.Name',
    hint: 'CES.RefuseForbidden.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  });
  hooks().on('cosmere-rpg.preUseItem', ((
    item: ItemDocument & { actor?: ActorDocument | null },
    { actor = item.actor }: { actor?: ActorDocument | null } = {},
  ) => {
    const label = actor && (refusal(actor, item) ?? forbidden(actor, item) ?? targetRefusal(item));
    if (!label) return true;
    ui.notifications!.warn(label);
    return false;
  }) as (...args: never[]) => void);
}
