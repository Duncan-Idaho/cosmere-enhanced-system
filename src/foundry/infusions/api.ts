// `ces.infusions` (docs/api.md, § 11).
import type { InfusionsApi, Ref } from '../../api/types';
import { actorOf } from '../environment';
import { findInfusion, infusionsBy, infusionsOn, pendingOf } from './read';
import { portable, request } from './write';

const uuid = (ref: Ref) => (typeof ref === 'string' ? ref : ref.uuid);

export const infusionsApi = Object.freeze({
  by: (author) => infusionsBy(actorOf(author)),
  on: infusionsOn,
  get: findInfusion,
  pending: (author) => pendingOf(actorOf(author)),
  infuse: async (author, options) =>
    request({
      type: 'infuse',
      author: actorOf(author).uuid,
      options: { ...options, into: portable(options.into) },
    }),
  reinfuse: async (id, points, options = {}) =>
    request({ type: 'reinfuse', id, points, reason: options.reason }),
  drain: async (id, points, { by, reason } = {}) =>
    request({ type: 'drain', id, points, by: by && uuid(by), reason }),
  recover: async (id, points, options = {}) =>
    request({ type: 'recover', id, points, reason: options.reason }),
  move: async (id, into, options = {}) =>
    request({ type: 'move', id, into: portable(into), reason: options.reason }),
  end: async (id, options = {}) => request({ type: 'end', id, reason: options.reason }),
  refuse: async (asked) => request({ type: 'refuse', request: asked }),
} satisfies Omit<InfusionsApi, 'range' | 'openReinfuse' | 'openRecover'>);
