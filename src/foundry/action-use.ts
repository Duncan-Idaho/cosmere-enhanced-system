// Règle `action.use` : ce qu'une action dit faire à son usage. Une seule règle, faite d'une liste de traitements ; une
// action qui donne à plusieurs quelque chose à faire ne donne qu'une annonce.
import type { RuleRequest, StateChange } from '../api/types';
import { ruleMode } from '../rules/automation';
import { talentStance, takesStance } from '../rules/stance-use';
import { automation } from '../settings/settings';
import { choice } from '../settings/choices';
import { STANCE_MODALITY } from '../stances/definitions';
import { type ApplyData, planApply, playApply, reachOf } from './action-apply';
import { actorOf, hooks, logError, translate } from './environment';
import { isMaintaining } from './maintain';
import { propose, registerRule, trigger } from './rules';
import type { ActorDocument, ItemDocument } from './types';

/** Ce qu'un traitement retient d'un usage : ce qui suit la règle, et ce qui est seulement proposé. */
interface Plan {
  follow?: object | null;
  offered?: object | null;
}

interface UseHandler {
  /** Ce que la demande de règle retient de cette action, ou `null` : rien à faire. */
  plan(item: ItemDocument, actor: ActorDocument): Plan | null;
  /** Fait ce que dit la demande ; rend les changements d'état, ou `null` si plus rien n'est à faire. */
  play(actor: ActorDocument, data: Record<string, unknown>): Promise<StateChange[] | null>;
}

const stanceHandler: UseHandler = {
  plan(item, actor) {
    const stance = talentStance(item);
    const wanted = choice('stanceOnUse');
    if (!stance || wanted === 'never' || actor.getMode?.(STANCE_MODALITY) === stance) return null;
    // « Toujours » vaut même quand la règle est en manuel : la posture est prise ici, sans la règle.
    if (wanted === 'always' && !takesStance('rule', ruleMode(automation(), 'action.use'))) {
      actor.setMode?.(STANCE_MODALITY, stance).catch((error: unknown) => logError('stance', error));
      return null;
    }
    return { follow: { stance } };
  },
  async play(actor, { stance }) {
    if (typeof stance !== 'string' || actor.getMode?.(STANCE_MODALITY) === stance) return null;
    await actor.setMode!(STANCE_MODALITY, stance);
    return [];
  },
};

const applyHandler: UseHandler = { plan: planApply, play: playApply };

/** Les traitements, dans l'ordre où ils sont joués. */
export const USE_HANDLERS: UseHandler[] = [stanceHandler, applyHandler];

async function play({ actor: uuid, data }: RuleRequest) {
  const actor = actorOf(uuid);
  let acted = false;
  const changes: StateChange[] = [];
  for (const handler of USE_HANDLERS) {
    const done = await handler.play(actor, data);
    if (!done) continue;
    acted = true;
    changes.push(...done);
  }
  return acted ? { label: translate('CES.Events.UseDone', { name: actor.name }), changes } : null;
}

/** La demande faite d'un côté des plans ; `null` si aucun traitement n'en a. */
const gather = (plans: (Plan | null)[], side: keyof Plan) => {
  const found = plans.flatMap((plan) => plan?.[side] ?? []);
  return found.length ? (Object.assign({}, ...found) as Record<string, unknown>) : null;
};

export function registerActionUse(): void {
  registerRule('action.use', {
    reach: ({ data }) => reachOf(data as unknown as ApplyData),
    play,
  });
  hooks().on(
    'cosmere-rpg.useItem',
    (used: ItemDocument & { actor?: ActorDocument | null; uuid: string }, options?: object) => {
      const actor = used.actor;
      if (!actor || isMaintaining(options)) return;
      const plans = USE_HANDLERS.map((handler) => handler.plan(used, actor));
      const follow = gather(plans, 'follow');
      const offered = gather(plans, 'offered');
      if (!follow && !offered) return;
      const due = translate('CES.Events.UseDue', { name: actor.name });
      const request = (data: Record<string, unknown>) => ({
        rule: 'action.use' as const,
        actor: actor.uuid,
        data: { item: used.uuid, ...data },
      });
      // En auto : ce qui suit la règle est joué, le reste est annoncé à part. En manuel : une seule annonce pour tout.
      if (ruleMode(automation(), 'action.use') === 'auto') {
        if (follow) void trigger(request(follow), due);
        if (offered) void propose(request(offered), due);
      } else {
        const all: Record<string, unknown> = { ...follow, ...offered };
        delete all.only;
        void trigger(request(all), due);
      }
    },
  );
}
