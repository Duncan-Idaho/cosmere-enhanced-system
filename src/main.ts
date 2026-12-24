import { createApi } from './api';
import { MODULE_ID } from './constants';
import { startWatching, watchStates } from './foundry/announce';
import { registerConditions, registerExpiryEvents, skipContributions } from './foundry/conditions';
import { hooks } from './foundry/environment';
import { refreshActors, wrapPreparation } from './foundry/prepare';
import { registerQuery, renameWithValue } from './foundry/write';

Hooks.once('init', () => {
  registerConditions();
  registerExpiryEvents();
  skipContributions();
  wrapPreparation(startWatching);
  registerQuery();
  watchStates();
  hooks().on('preUpdateActiveEffect', renameWithValue);
  for (const hook of ['createSetting', 'updateSetting']) {
    hooks().on(hook, ({ key }: { key: string }) => {
      if (key === `${MODULE_ID}.automation`) refreshActors();
    });
  }

  const module = game.modules!.get(MODULE_ID)! as unknown as { version: string; api: unknown };
  const api = createApi(module.version);
  module.api = api;
  hooks().callAll(`${MODULE_ID}.init`, api);
});
