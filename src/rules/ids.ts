import type { RuleId } from '../api/types';

/** Les règles du premier jalon, dans l'ordre où les réglages les montrent. */
export const RULE_IDS = [
  'speed.net',
  'surprised.turnEnd',
  'afflicted.turnEnd',
  'empowered.refill',
  'empowered.rest',
  'exhausted.longRest',
  'disoriented.vision',
  'health.zero',
  'health.recover',
  'injury.state',
  'life.return',
  'action.use',
  'action.maintain',
  'infusion.place',
  'infusion.upkeep',
  'infusion.heal',
  'infusion.zone',
  'infusion.broken',
  'braced.end',
  'stance.combatEnd',
] as const satisfies readonly RuleId[];

// Une règle ajoutée au type sans l'être à la liste ne compile pas.
type Missing = Exclude<RuleId, (typeof RULE_IDS)[number]>;
export const COMPLETE: [Missing] extends [never] ? true : Missing = true;
