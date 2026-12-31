// Sans MJ, aucune étape d'une rencontre n'est jouée : une carte, une par rencontre, dit qui attend quoi. Seul ce que le
// socle aurait fait compte : une règle en manuel n'agit pas seule.
import type { RuleId } from '../../api/types';
import { ruleMode } from '../../rules/automation';
import { automation } from '../../settings/settings';
import { translate } from '../environment';
import { infusionsBy } from '../infusions/read';
import { alertNoGM } from '../no-gm';
import { readDuration } from '../read';
import type { ActorDocument, CombatDocument } from '../types';

const auto = (rule: RuleId) => ruleMode(automation(), rule) === 'auto';

/** Les règles d'étape qui tiennent à un état. */
const BY_STATUS = [
  ['afflicted.turnEnd', 'afflicted'],
  ['surprised.turnEnd', 'surprised'],
  ['empowered.refill', 'empowered'],
] as const;

/** Une durée que les étapes de la rencontre finissent. */
const counted = (actor: ActorDocument) =>
  [...actor.effects].some((effect) => {
    if (!effect.active) return false;
    const { value, units, expiry } = readDuration(effect);
    return (
      /^(turn|round|combat)/.test(expiry ?? '') ||
      (value !== null && (units === 'rounds' || units === 'turns'))
    );
  });

function waiting(actor: ActorDocument): string[] {
  const found: string[] = [];
  if (auto('infusion.upkeep') && infusionsBy(actor).some(({ parent }) => !parent)) {
    found.push(translate('CES.NoGM.Infusions'));
  }
  for (const [rule, status] of BY_STATUS) {
    if (auto(rule) && actor.statuses.has(status)) {
      found.push(translate(`CES.Rules.${rule}.Name`));
    }
  }
  if (counted(actor)) found.push(translate('CES.NoGM.Durations'));
  return found;
}

export async function alertUnplayed(combat: CombatDocument): Promise<void> {
  const actors = new Map<string, ActorDocument>();
  for (const { actor } of combat.combatants) {
    if (actor) actors.set(actor.uuid, actor as ActorDocument);
  }
  const touched = [...actors.values()].flatMap((actor) => {
    const found = waiting(actor);
    return found.length ? [{ actor, line: `${actor.name} : ${found.join(', ')}` }] : [];
  });
  if (!touched.length) return;
  await alertNoGM({
    cause: 'combat',
    key: `combat:${combat.id}`,
    actors: touched.map(({ actor }) => actor),
    lines: touched.map(({ line }) => line),
  });
}
