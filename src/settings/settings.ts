// Les réglages du monde du socle.
import type { AutomationSetting } from '../api/types';
import { MODULE_ID } from '../constants';
import { normalize } from '../rules/automation';

const AUTOMATION = 'automation';
/** La clé du document de réglage, telle que les hooks la donnent. */
export const AUTOMATION_KEY = `${MODULE_ID}.${AUTOMATION}`;
const FORMAT = 'formatVersion';
export const SHEET = 'sheet';
export const ASK_END = 'askEnd';
const TAKEN_OVER = 'takenOver';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-enhanced-system.automation': object;
    'cosmere-enhanced-system.formatVersion': number;
    'cosmere-enhanced-system.sheet': boolean;
    'cosmere-enhanced-system.askEnd': boolean;
    'cosmere-enhanced-system.takenOver': object;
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
  game.settings!.register(MODULE_ID, TAKEN_OVER, {
    scope: 'world',
    config: false,
    type: Array as never,
    default: [],
  });
}

/** Les modules d'origine dont les réglages ont été repris (migration). */
export const takenOver = (): string[] => {
  const value = game.settings!.get(MODULE_ID, TAKEN_OVER) as unknown;
  return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];
};

export const setTakenOver = (value: string[]) =>
  game.settings!.set(MODULE_ID, TAKEN_OVER, value as never);

/** Les greffes sur la fiche du système sont-elles permises ? */
export const sheetEnabled = (): boolean => game.settings!.get(MODULE_ID, SHEET);

/** Demander la fin d'un état posé à la main ? Foundry 14 seulement : la 13 ne compte pas les durées. */
export const askEndEnabled = (): boolean =>
  game.release!.generation >= 14 && game.settings!.get(MODULE_ID, ASK_END);

export const automation = (): AutomationSetting =>
  normalize(game.settings!.get(MODULE_ID, AUTOMATION));

export const setAutomation = (value: AutomationSetting) =>
  game.settings!.set(MODULE_ID, AUTOMATION, value);

export const formatVersion = (): number => game.settings!.get(MODULE_ID, FORMAT);

export const setFormatVersion = (value: number) => game.settings!.set(MODULE_ID, FORMAT, value);
