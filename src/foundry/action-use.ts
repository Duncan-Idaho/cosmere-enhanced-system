// Règle `action.use` : ce qu'une action dit faire à son usage. Une seule règle, faite d'une liste de traitements ; une
// action qui donne à plusieurs quelque chose à faire ne donne qu'une annonce.
import type { RuleRequest, StateChange } from '../api/types';
import { ruleMode } from '../rules/automation';
import { talentStance, takesStance } from '../rules/stance-use';
import { automation } from '../settings/settings';
import { choice } from '../settings/choices';
import { STANCE_MODALITY } from '../stances/definitions';
import { actorOf, hooks, logError, translate } from './environment';
import { registerRule, trigger } from './rules';
import type { ActorDocument, ItemDocument } from './types';

interface UseHandler {
  /** Ce que la demande de règle retient de cette action, ou `null` : rien à faire. */
  plan(item: ItemDocument, actor: ActorDocument): Record<string, unknown> | null;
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
    return { stance };
  },
  async play(actor, { stance }) {
    if (typeof stance !== 'string' || actor.getMode?.(STANCE_MODALITY) === stance) return null;
    await actor.setMode!(STANCE_MODALITY, stance);
    return [];
  },
};

/** Les traitements, dans l'ordre où ils sont joués. */
export const USE_HANDLERS: UseHandler[] = [stanceHandler];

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

export function registerActionUse(): void {
  registerRule('action.use', { play });
  hooks().on(
    'cosmere-rpg.useItem',
    (used: ItemDocument & { actor?: ActorDocument | null; uuid: string }) => {
      const actor = used.actor;
      if (!actor) return;
      const plans = USE_HANDLERS.map((handler) => handler.plan(used, actor)).filter(Boolean);
      if (!plans.length) return;
      const data = Object.assign({ item: used.uuid }, ...plans) as Record<string, unknown>;
      void trigger(
        { rule: 'action.use', actor: actor.uuid, data },
        translate('CES.Events.UseDue', { name: actor.name }),
      );
    },
  );
}
