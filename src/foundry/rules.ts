// Les règles dans Foundry : le moteur (rules/engine.ts) branché sur le réglage `automation`, l'annonce
// `cosmere-enhanced-system.rule` et la requête au MJ actif. Chaque règle s'inscrit depuis son fichier par `registerRule`.
import type { RuleEvent, RulesApi } from '../api/types';
import { MODULE_ID } from '../constants';
import { ruleMode } from '../rules/automation';
import { createEngine, type RuleCall } from '../rules/engine';
import { RULE_IDS } from '../rules/ids';
import { automation } from '../settings/settings';
import { config, hooks, logError } from './environment';

const QUERY = `${MODULE_ID}.rules`;
/** Une règle jouée chez un autre client, à annoncer chez le MJ actif. */
const ANNOUNCE = `${MODULE_ID}.announce`;

const isRuleId = (id: unknown): boolean => (RULE_IDS as readonly unknown[]).includes(id);

const engine = createEngine({
  activeGM() {
    const gm = game.users!.activeGM;
    return gm ? (gm.isSelf ? 'self' : 'other') : 'none';
  },
  owns(actor) {
    return !!(fromUuidSync(actor as never) as { isOwner?: boolean } | null)?.isOwner;
  },
  forward(call) {
    const gm = game.users!.activeGM as unknown as {
      query(name: string, data: object, options: object): Promise<RuleEvent | null>;
    };
    return gm.query(QUERY, call, { timeout: 60_000 });
  },
  mode: (rule) => ruleMode(automation(), rule),
  announce,
  logError,
});

/** `cosmere-enhanced-system.rule`, chez le MJ actif ; sans MJ actif, chez ce client, qui a joué la règle. */
function announce(event: RuleEvent): void {
  const gm = game.users!.activeGM as unknown as {
    isSelf: boolean;
    query(name: string, data: object, options: object): Promise<unknown>;
  } | null;
  if (!gm || gm.isSelf) return void hooks().callAll(`${MODULE_ID}.rule`, event);
  gm.query(ANNOUNCE, event, { timeout: 60_000 }).catch((error: unknown) =>
    logError(`rule ${event.rule}`, error),
  );
}

export const registerRule = engine.register;
/** Une règle se déclenche : `due` en manuel, jouée puis `done` en auto ; transmise au MJ actif s'il est ailleurs. */
export const trigger = engine.trigger;
/** Annoncée `due` quel que soit le mode. */
export const propose = engine.propose;
/** Résolue quand aucune règle n'est plus en cours chez ce client. */
export const rulesSettled = engine.settled;

const api: RulesApi = {
  ids: RULE_IDS,
  mode: (rule) => ruleMode(automation(), rule),
  run: (request) => engine.run(request),
};
export const rulesApi = Object.freeze(api);

export function registerRulesQuery(): void {
  config().queries[ANNOUNCE] = async (event: RuleEvent) => {
    if (isRuleId(event?.rule)) hooks().callAll(`${MODULE_ID}.rule`, event);
    return true;
  };
  config().queries[QUERY] = async (call: RuleCall) => {
    if (!isRuleId(call?.request?.rule) || typeof call.request.actor !== 'string') return null;
    try {
      return await engine.receive(call);
    } catch (error) {
      logError('rules query', error);
      throw error;
    }
  };
}
