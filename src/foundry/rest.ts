// Repos : un niveau d'Exhausted en moins au repos long, fin d'Empowered.
import type { RuleRequest, StateChange } from '../api/types';
import { MODULE_ID } from '../constants';
import { endsEmpowered, restedExhausted, type RestType } from '../rules/recovery';
import { choice } from '../settings/choices';
import { actorOf, config, hooks, logError, translate } from './environment';
import { expire } from './expiry';
import { summarize } from './read';
import { registerRule, trigger } from './rules';
import type { ActorDocument } from './types';
import { write } from './write';

const QUERY = `${MODULE_ID}.rest`;

/** Un repos, tel qu'il voyage vers le MJ actif. */
interface Rest {
  actor: string;
  rest: RestType;
}

const exhausted = (actor: string) =>
  restedExhausted(summarize(actorOf(actor), 'exhausted').instances);

/** Ceux posés sur le personnage : la fin de celui d'un objet dépend de l'objet. */
const empowered = (actor: string) =>
  summarize(actorOf(actor), 'empowered').instances.filter(({ removable }) => removable);

/** Retire ces effets, ou leur retire des niveaux ; rend les changements faits. */
async function removeEach(
  { rule, actor }: RuleRequest,
  effects: string[],
  levels?: number,
): Promise<StateChange[]> {
  const changes: StateChange[] = [];
  for (const target of effects) {
    const label = translate(`CES.Rules.${rule}.Name`);
    const options = { reason: { rule, label }, ...(levels && { levels }) };
    const result = await write({ type: 'remove', actor, target, options });
    if (result.ok) changes.push(result.change);
  }
  return changes;
}

export function registerRest(): void {
  registerRule('exhausted.longRest', {
    applies: ({ actor }) => exhausted(actor) !== null,
    async play(request) {
      const changes = await removeEach(request, [exhausted(request.actor)!.effect], 1);
      if (!changes.length) return null;
      const actor = actorOf(request.actor);
      // Lu sur le personnage : une blessure peut garder l'état.
      const { level } = summarize(actor, 'exhausted');
      const key = level > 0 ? 'lowered' : 'removed';
      const data = { name: actor.name, level: String(level) };
      return { label: translate(`CES.Done.exhausted.${key}`, data), changes };
    },
  });
  registerRule('empowered.rest', {
    applies: ({ actor }) => empowered(actor).length > 0,
    async play(request) {
      const effects = empowered(request.actor).map(({ effect }) => effect);
      const changes = await removeEach(request, effects);
      if (!changes.length) return null;
      const { name } = actorOf(request.actor);
      return { label: translate('CES.Done.empowered', { name }), changes };
    },
  });

  config().queries[QUERY] = ({ actor, rest }: Rest) => afterRest(actorOf(actor), rest);
  // Annoncé par le système chez le seul client qui repose le personnage, une fois le dialogue confirmé : la suite est
  // au MJ actif, ou sans lui à ce client.
  hooks().on('cosmere-rpg.rest', (actor: ActorDocument, rest: RestType) => {
    const gm = game.users!.activeGM as unknown as {
      isSelf: boolean;
      query(name: string, data: Rest, options: object): Promise<unknown>;
    } | null;
    const done =
      !gm || gm.isSelf
        ? afterRest(actor, rest)
        : gm.query(QUERY, { actor: actor.uuid, rest }, { timeout: 60_000 });
    done.catch((error: unknown) => logError(`rest of ${actor.name}`, error));
  });
}

async function afterRest(actor: ActorDocument, rest: RestType): Promise<void> {
  const { uuid, name, type } = actor;
  const data = { rest };
  if (rest === 'long') {
    const label = translate('CES.Due.exhausted', { name });
    await trigger({ rule: 'exhausted.longRest', actor: uuid, data }, label);
  }
  // Un adversaire garde Empowered, comme avec le module d'origine.
  if (type === 'character' && endsEmpowered(rest, choice('empoweredRest'))) {
    const label = translate('CES.Due.empowered', { name });
    await trigger({ rule: 'empowered.rest', actor: uuid, data }, label);
  }
  await expire([actor], `${MODULE_ID}.rest`);
  if (rest === 'long') await expire([actor], `${MODULE_ID}.longRest`);
}
