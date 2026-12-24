// L'API publique (docs/api.md). Les parties des sous-issues suivantes s'y ajoutent : `rolls`, `turns`, `catalog`,
// `positions`, `stance`.
import { fingerprint } from '../catalog/fingerprint';
import { MODULE_ID } from '../constants';
import { computeUsable } from '../data/compute';
import { actorOf, resolve, translate } from '../foundry/environment';
import { publish } from '../foundry/prepare';
import { appliedEffects, listStates, summarize } from '../foundry/read';
import { rulesApi } from '../foundry/rules';
import { write } from '../foundry/write';
import { DEFINITIONS, isStatusId } from '../states/definitions';
import type { ActorData, CosmereEnhancedSystemApi, Ref, StatesApi, StatusId } from './types';

export type AvailableApi = Pick<
  CosmereEnhancedSystemApi,
  'version' | 'states' | 'rules' | 'data' | 'usable'
>;

function known(status: StatusId): StatusId {
  if (!isStatusId(status)) throw new Error(`${MODULE_ID} | unknown status: ${String(status)}`);
  return status;
}

const uuidOf = (ref: Ref) => actorOf(ref).uuid;

const states: StatesApi = {
  definitions: DEFINITIONS,
  list: (actor) => listStates(actorOf(actor)),
  get: ((actor: Ref, status: StatusId) =>
    summarize(actorOf(actor), known(status))) as StatesApi['get'],
  has: (actor, status) => summarize(actorOf(actor), known(status)).active,
  apply: async (actor, status, options = {}) =>
    write({ type: 'apply', actor: uuidOf(actor), status: known(status), options }),
  remove: async (actor, target, options = {}) =>
    write({ type: 'remove', actor: uuidOf(actor), target, options }),
  restore: async (undo) => write({ type: 'restore', undo }),
};

export function createApi(version: string): AvailableApi {
  return Object.freeze({
    version,
    states: Object.freeze(states),
    rules: rulesApi,
    data(ref: Ref): ActorData {
      const actor = actorOf(ref);
      const { rolls, grants, costs, speed, actions } = (actor.flags[MODULE_ID] ??
        {}) as unknown as Partial<ActorData>;
      return rolls && grants && costs && speed && actions
        ? { rolls, grants, costs, speed, actions }
        : publish(actor);
    },
    usable(ref: Ref, item: Ref) {
      const id = (resolve(item) as { system?: { id?: string } } | null)?.system?.id;
      return computeUsable(appliedEffects(actorOf(ref)), id ? fingerprint(id) : null, translate);
    },
  });
}
