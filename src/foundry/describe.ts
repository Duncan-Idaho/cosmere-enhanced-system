// La fin d'un état, en clair, pour la description de son effet.
import type { StateDuration, StateStart } from '../api/types';
import { MODULE_ID } from '../constants';
import { translate } from './environment';

const nameOf = ({ combat, combatant }: StateStart): string | null =>
  (combat && combatant && game.combats!.get(combat)?.combatants.get(combatant)?.name) || null;

/** Une durée dont le nombre peut déjà être un texte (« rangs en … »). */
export type SaidDuration = Omit<StateDuration, 'value'> & { value: number | string | null };

export function describeDuration(duration: SaidDuration, start: StateStart): string {
  const { value, units, expiry } = duration;
  const name = expiry?.startsWith('turn') ? nameOf(start) : null;
  const whose = name ? ` (${foundry.utils.escapeHTML(name)})` : '';
  // Compté en rounds sur un tour, le moment se dit (« à la fin du tour (Kal), round 3 »), pas l'attente.
  if (name && typeof value === 'number' && units === 'rounds' && start.round !== null) {
    const round = translate('CES.Duration.InRound', { round: String(start.round + value) });
    const text = `${translate(`CES.Expiry.${label(expiry!)}`)}${whose}, ${round}`;
    return translate('CES.Duration.Ends', { text });
  }
  const length =
    value === null ? null : translate(`CES.Duration.${units}`, { value: String(value) });
  const event = expiry && translate(`CES.Expiry.${label(expiry)}`);
  const text = [length, event].filter(Boolean).join(', ') || translate('CES.Duration.none');
  return translate('CES.Duration.Ends', { text: text + whose });
}

/** La phrase, telle que la description de l'effet la porte. */
export const durationNote = (duration: StateDuration, start: StateStart): string =>
  `<p>${describeDuration(duration, start)}</p>`;

/** `turnEnd` → `TurnEnd`, `cosmere-enhanced-system.longRest` → `LongRest`. */
function label(expiry: string): string {
  const name = expiry.replace(`${MODULE_ID}.`, '');
  return name[0]!.toUpperCase() + name.slice(1);
}
