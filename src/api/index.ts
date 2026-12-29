// L'API publique (docs/api.md).
import type { ItemDocument } from '../foundry/types';
import { usable } from '../foundry/usable';
import { MODULE_ID } from '../constants';
import { catalogApi } from '../foundry/catalog';
import { actorOf, resolve } from '../foundry/environment';
import { positions } from '../foundry/positions';
import { actorData } from '../foundry/prepare';
import { listStates, summarize } from '../foundry/read';
import { rolls } from '../foundry/rolls';
import { infusionsApi } from '../foundry/infusions/api';
import { sceneApi } from '../foundry/scene-end';
import { stanceOf } from '../foundry/stance';
import { turnsApi } from '../foundry/turns';
import { rulesApi } from '../foundry/rules';
import { write } from '../foundry/write';
import { manageState } from '../sheet/valued-states';
import { DEFINITIONS, isStatusId } from '../states/definitions';
import type { ActorData, CosmereEnhancedSystemApi, Ref, StatesApi, StatusId } from './types';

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
  manage: async (actor, status, options) => manageState(actorOf(actor), status, options),
  restore: async (undo) => write({ type: 'restore', undo }),
};

export function createApi(version: string): CosmereEnhancedSystemApi {
  return Object.freeze({
    version,
    states: Object.freeze(states),
    rules: rulesApi,
    turns: turnsApi,
    catalog: catalogApi,
    rolls: Object.freeze(rolls),
    positions: Object.freeze(positions),
    scene: sceneApi,
    infusions: infusionsApi,
    stance: (ref: Ref) => stanceOf(actorOf(ref)),
    data: (ref: Ref): ActorData => actorData(actorOf(ref)),
    usable: (ref: Ref, item: Ref) => usable(actorOf(ref), resolve(item) as ItemDocument | null),
  });
}
