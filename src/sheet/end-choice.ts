// La fin choisie quand un état est posé à la main, sans Foundry : ce que la fenêtre propose, et la durée qui en résulte.
import type { ApplyStateOptions, StateDuration, StatusId } from '../api/types';
import { MODULE_ID } from '../constants';

interface End {
  id: string;
  duration: StateDuration | null;
  /** Compté sur le tour en cours, ou sur ceux d'un combattant à choisir ; sinon, ne dépend d'aucun tour. */
  turn?: 'running' | 'chosen';
  /** Seulement pendant une rencontre. */
  combat?: true;
}

const until = (expiry: StateDuration['expiry']): StateDuration => ({
  value: null,
  units: 'seconds',
  expiry,
});
const turns = (value: number, expiry: StateDuration['expiry']): StateDuration => ({
  value,
  units: 'turns',
  expiry,
});

export const ENDS: readonly End[] = [
  { id: 'none', duration: null },
  { id: 'thisTurn', duration: turns(0, 'turnEnd'), turn: 'running', combat: true },
  { id: 'nextTurnStart', duration: turns(1, 'turnStart'), turn: 'chosen', combat: true },
  { id: 'nextTurnEnd', duration: turns(1, 'turnEnd'), turn: 'chosen', combat: true },
  { id: 'combat', duration: until('combatEnd'), combat: true },
  { id: 'scene', duration: until(`${MODULE_ID}.sceneEnd`) },
  { id: 'rest', duration: until(`${MODULE_ID}.rest`) },
  { id: 'longRest', duration: until(`${MODULE_ID}.longRest`) },
];

/** Les fins à proposer. */
export const endsFor = (combat: boolean, running: string | null): End[] =>
  ENDS.filter((end) => (combat || !end.combat) && (running || end.turn !== 'running'));

/** Ce qui est choisi, au format de l'API ; `running` : le combattant dont c'est le tour. */
export function endOptions(
  { end, turnOf }: { end?: string; turnOf?: string },
  running: string | null,
): Pick<ApplyStateOptions, 'duration' | 'start'> {
  const chosen = ENDS.find(({ id }) => id === end);
  if (!chosen?.duration) return {};
  const combatant = chosen.turn === 'running' ? running : chosen.turn === 'chosen' && turnOf;
  return { duration: chosen.duration, ...(combatant ? { start: { combatant } } : {}) };
}

/** Des états dont la fin est un geste, un repos ou une règle à elle : le clic les pose sans rien demander. */
const OWN_END: readonly StatusId[] = [
  'braced',
  'burrowing',
  'dead',
  'empowered',
  'exhausted',
  'flying',
  'hidden',
  'prone',
  'surprised',
  'unconscious',
];

export const asksEnd = (status: StatusId): boolean => !OWN_END.includes(status);
