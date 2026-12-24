// Manuel ou auto, sans Foundry : lire le réglage `automation` et le refaire depuis un formulaire.
import type { AutomationSetting, RuleId, RuleMode } from '../api/types';
import { RULE_IDS } from './ids';

const isMode = (value: unknown): value is RuleMode => value === 'manual' || value === 'auto';

/** Le réglage tel qu'enregistré, sans ce qui est illisible ; tout est en manuel par défaut. */
export function normalize(value: unknown): AutomationSetting {
  const stored = (value ?? {}) as { default?: unknown; rules?: Record<string, unknown> };
  const rules: AutomationSetting['rules'] = {};
  for (const id of RULE_IDS) {
    const mode = stored.rules?.[id];
    if (isMode(mode)) rules[id] = mode;
  }
  return { default: isMode(stored.default) ? stored.default : 'manual', rules };
}

export const ruleMode = (value: AutomationSetting, rule: RuleId): RuleMode =>
  value.rules[rule] ?? value.default;

/** Le réglage qui donne ces modes : une règle n'y figure que si elle diffère du choix général. */
export function setting(
  general: RuleMode,
  modes: Partial<Record<RuleId, RuleMode>>,
): AutomationSetting {
  const rules: AutomationSetting['rules'] = {};
  for (const id of RULE_IDS) {
    const mode = modes[id];
    if (mode && mode !== general) rules[id] = mode;
  }
  return { default: general, rules };
}
