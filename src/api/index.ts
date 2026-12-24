// L'API publique (docs/api.md). Les parties des sous-issues suivantes s'y ajoutent : `catalog`.
import { fingerprint } from '../catalog/fingerprint';
import { MODULE_ID } from '../constants';
import { computeUsable } from '../data/compute';
import { actorOf, resolve, translate } from '../foundry/environment';
import { positions } from '../foundry/positions';
import { actorData } from '../foundry/prepare';
import { appliedEffects, listStates, summarize } from '../foundry/read';
import { rolls } from '../foundry/rolls';
import { stanceOf } from '../foundry/stance';
import { turnsApi } from '../foundry/turns';
import { rulesApi } from '../foundry/rules';
import { write } from '../foundry/write';
import { DEFINITIONS, isStatusId } from '../states/definitions';
import type { ActorData, CosmereEnhancedSystemApi, Ref, StatesApi, StatusId } from './types';

export type AvailableApi = Pick<
  CosmereEnhancedSystemApi,
  'version' | 'states' | 'rules' | 'turns' | 'data' | 'usable' | 'rolls' | 'positions' | 'stance'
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
    turns: turnsApi,
    rolls: Object.freeze(rolls),
    positions: Object.freeze(positions),
    stance: (ref: Ref) => stanceOf(actorOf(ref)),
    data: (ref: Ref): ActorData => actorData(actorOf(ref)),
    usable(ref: Ref, item: Ref) {
      const id = (resolve(item) as { system?: { id?: string } } | null)?.system?.id;
      return computeUsable(appliedEffects(actorOf(ref)), id ? fingerprint(id) : null, translate);
    },
  });
}
