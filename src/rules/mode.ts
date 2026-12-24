import type { AutomationSetting, RuleId, RuleMode } from '../api/types';
import { MODULE_ID } from '../constants';
export function ruleModeOf(rule: RuleId): RuleMode {
  const settings = game.settings as unknown as {
    settings: Map<string, unknown>;
    get(m: string, k: string): AutomationSetting;
  };
  if (!settings.settings.has(`${MODULE_ID}.automation`)) return 'manual';
  const { rules, default: general } = settings.get(MODULE_ID, 'automation');
  return rules[rule] ?? general;
}
