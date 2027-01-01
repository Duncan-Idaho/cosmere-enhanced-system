import { createApi } from './api';
import { MODULE_ID } from './constants';
import { startWatching, watchStates } from './foundry/announce';
import { registerConditions, registerExpiryEvents, skipContributions } from './foundry/conditions';
import { suspendDuplicates } from './foundry/duplicates';
import { hooks } from './foundry/environment';
import { refreshActors, wrapPreparation } from './foundry/prepare';
import { takeOverExpiry } from './foundry/native-expiry';
import { registerNoGM } from './foundry/no-gm';
import { registerAnchor } from './foundry/start';
import { registerErudition } from './foundry/handbook-erudition';
import { registerHealth } from './foundry/health';
import { registerInjury } from './foundry/injury';
import { registerInjurySurprised } from './foundry/injury-surprised';
import { registerRest } from './foundry/rest';
import { registerSceneEnd } from './foundry/scene-end';
import { registerInfusionHeal } from './foundry/infusions/heal';
import { registerInfusionPlace } from './foundry/infusions/place';
import { registerLater } from './foundry/infusions/later';
import { registerOfferQuery } from './foundry/infusions/offer';
import { registerInfusionRange } from './foundry/infusions/range';
import { registerReinfuse } from './foundry/infusions/reinfuse';
import { registerInfusionUpkeep } from './foundry/infusions/upkeep';
import { watchInfusions } from './foundry/infusions/watch';
import { registerInfusionTiles, settleTiles } from './foundry/infusions/tiles';
import { registerInfusionTokens, settleTokens } from './foundry/infusions/tokens';
import { registerInfusionZones, settleZones } from './foundry/infusions/zones';
import { registerInfusionsQuery } from './foundry/infusions/write';
import { watchSenders } from './foundry/sender';
import { registerRulesQuery } from './foundry/rules';
import { registerTurnRules } from './foundry/rules/turn';
import { registerTurnsQuery, watchTurns } from './foundry/turns';
import { watchVision } from './foundry/vision';
import { registerQuery, renameWithValue } from './foundry/write';
import { migrate } from './migration';
import { registerChoices } from './settings/choices';
import { registerActions, offerOnce } from './foundry/actions';
import { registerSurgeActions, settleEveryone } from './foundry/surge-actions';
import { registerInfusionPoints } from './foundry/infusions/points';
import { registerActionUse } from './foundry/action-use';
import { registerMaintain } from './foundry/maintain';
import { registerLifeUse } from './foundry/life-use';
import { registerRequirements } from './foundry/requirements';
import { registerBracedEnd } from './foundry/braced-end';
import { registerStanceEnd } from './foundry/stance-end';
import { registerStanceRemoval } from './foundry/stance';
import { registerSheet } from './sheet';
import { registerRecover } from './sheet/recover';
import { registerMenu } from './settings/menu';
import { AUTOMATION_KEY, registerSettings } from './settings/settings';

Hooks.once('init', () => {
  registerSettings();
  registerChoices();
  registerMenu();

  registerConditions();
  registerExpiryEvents();
  skipContributions();
  suspendDuplicates();
  takeOverExpiry();
  registerAnchor();
  wrapPreparation(startWatching);
  registerQuery();
  watchSenders();
  registerRulesQuery();
  registerInfusionsQuery();
  registerOfferQuery();
  registerLater();
  registerTurnsQuery();
  registerNoGM();
  registerTurnRules();
  watchTurns();
  registerRest();
  registerHealth();
  registerInjury();
  registerInjurySurprised();
  watchStates();
  registerActions();
  registerSurgeActions();
  registerRequirements();
  registerActionUse();
  registerMaintain();
  registerLifeUse();
  registerBracedEnd();
  registerStanceEnd();
  registerStanceRemoval();
  registerSceneEnd();
  watchInfusions();
  registerInfusionPlace();
  registerInfusionZones();
  registerInfusionTiles();
  registerInfusionTokens();
  registerInfusionPoints();
  registerInfusionUpkeep();
  registerInfusionHeal();
  registerInfusionRange();
  registerReinfuse();
  registerRecover();
  registerErudition();
  hooks().on('preUpdateActiveEffect', renameWithValue);
  for (const hook of ['createSetting', 'updateSetting']) {
    hooks().on(hook, ({ key }: { key: string }) => {
      if (key === AUTOMATION_KEY || key === `${MODULE_ID}.catalogApply`) refreshActors();
    });
  }

  const module = game.modules!.get(MODULE_ID)! as unknown as { version: string; api: unknown };
  const api = createApi(module.version);
  module.api = api;
  hooks().callAll(`${MODULE_ID}.init`, api);

  // En dernier : rien des règles n'en dépend.
  registerSheet();
});

Hooks.once('ready', () => {
  // La vision des jetons se lit après la reprise des drapeaux d'Advanced Encounters.
  void migrate()
    .finally(watchVision)
    .then(settleEveryone)
    .then(settleZones)
    .then(settleTiles)
    .then(settleTokens)
    .then(offerOnce);
});
