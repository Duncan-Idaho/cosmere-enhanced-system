// Les réglages du monde du socle.
import type { AutomationSetting } from '../api/types';
import { MODULE_ID } from '../constants';
import { normalize } from '../rules/automation';

const AUTOMATION = 'automation';
/** La clé du document de réglage, telle que les hooks la donnent. */
export const AUTOMATION_KEY = `${MODULE_ID}.${AUTOMATION}`;
const FORMAT = 'formatVersion';
export const SHEET = 'sheet';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.automation': object;
    'cosmere-enhanced-system.formatVersion': number;
    'cosmere-enhanced-system.sheet': boolean;
  }
}

export function registerSettings(): void {
  game.settings!.register(MODULE_ID, AUTOMATION, {
    scope: 'world',
    config: false,
    // `Object` n'entre pas dans les types de réglage de fvtt-types.
    type: Object as never,
    default: { default: 'manual', rules: {} },
  });
  game.settings!.register(MODULE_ID, FORMAT, {
    scope: 'world',
    config: false,
    type: Number,
    default: 0,
  });
}

/** Les greffes sur la fiche du système sont-elles permises ? */
export const sheetEnabled = (): boolean => game.settings!.get(MODULE_ID, SHEET);

export const automation = (): AutomationSetting =>
  normalize(game.settings!.get(MODULE_ID, AUTOMATION));

export const setAutomation = (value: AutomationSetting) =>
  game.settings!.set(MODULE_ID, AUTOMATION, value);

export const formatVersion = (): number => game.settings!.get(MODULE_ID, FORMAT);

export const setFormatVersion = (value: number) => game.settings!.set(MODULE_ID, FORMAT, value);
