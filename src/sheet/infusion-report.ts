// Dire pourquoi un geste sur une infusion n'a pas eu lieu.
import type { InfusionResult } from '../api/types';
import { translate } from '../foundry/environment';

const REFUSALS = ['noGM', 'noRight', 'notEnough', 'full', 'absent', 'settled'];

export function report(result: InfusionResult): void {
  // Sans MJ, le socle a déjà prévenu.
  if (result.ok || result.refused === 'noGM') return;
  const key = REFUSALS.includes(result.refused) ? result.refused : 'other';
  ui.notifications!.warn(translate(`CES.Infusions.Refusal.${key}`));
}
