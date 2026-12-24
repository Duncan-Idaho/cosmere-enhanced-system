// La fin d'un état, en clair, pour la description de son effet.
import type { StateDuration, StateStart } from '../api/types';
import { MODULE_ID } from '../constants';
import { translate } from './environment';

const nameOf = ({ combat, combatant }: StateStart): string | null =>
  (combat && combatant && game.combats!.get(combat)?.combatants.get(combatant)?.name) || null;

export function describeDuration(duration: StateDuration, start: StateStart): string {
  const { value, units, expiry } = duration;
  const length =
    value === null ? null : translate(`CES.Duration.${units}`, { value: String(value) });
  const event = expiry && translate(`CES.Expiry.${label(expiry)}`);
  const name = expiry?.startsWith('turn') ? nameOf(start) : null;
  const text = [length, event].filter(Boolean).join(', ') || translate('CES.Duration.none');
  const whose = name ? ` (${foundry.utils.escapeHTML(name)})` : '';
  return translate('CES.Duration.Ends', { text: text + whose });
}

/** `turnEnd` → `TurnEnd`, `cosmere-enhanced-system.longRest` → `LongRest`. */
function label(expiry: string): string {
  const name = expiry.replace(`${MODULE_ID}.`, '');
  return name[0]!.toUpperCase() + name.slice(1);
}
