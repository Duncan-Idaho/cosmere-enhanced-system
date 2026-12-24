import { createApi } from './api';
import { MODULE_ID } from './constants';
import { startWatching, watchStates } from './foundry/announce';
import { registerConditions, registerExpiryEvents, skipContributions } from './foundry/conditions';
import { hooks } from './foundry/environment';
import { refreshActors, wrapPreparation } from './foundry/prepare';
import { registerRulesQuery } from './foundry/rules';
import { registerTurnRules } from './foundry/rules/turn';
import { registerTurnsQuery, watchTurns } from './foundry/turns';
import { registerQuery, renameWithValue } from './foundry/write';
import { migrate } from './migration';
import { registerChoices } from './settings/choices';
import { registerMenu } from './settings/menu';
import { AUTOMATION_KEY, registerSettings } from './settings/settings';

Hooks.once('init', () => {
  registerSettings();
  registerChoices();
  registerMenu();

  registerConditions();
  registerExpiryEvents();
  skipContributions();
  wrapPreparation(startWatching);
  registerQuery();
  registerRulesQuery();
  registerTurnsQuery();
  registerTurnRules();
  watchTurns();
  watchStates();
  hooks().on('preUpdateActiveEffect', renameWithValue);
  for (const hook of ['createSetting', 'updateSetting']) {
    hooks().on(hook, ({ key }: { key: string }) => {
      if (key === AUTOMATION_KEY) refreshActors();
    });
  }

  const module = game.modules!.get(MODULE_ID)! as unknown as { version: string; api: unknown };
  const api = createApi(module.version);
  module.api = api;
  hooks().callAll(`${MODULE_ID}.init`, api);
});

Hooks.once('ready', () => void migrate());
