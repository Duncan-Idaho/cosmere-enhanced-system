// Ce que le socle lit des documents de Foundry et du système, dans les deux générations.
import type { MovementMode, StateDuration, StateStart } from '../api/types';
import type { EffectChange } from '../states/contributions';

export interface EffectDocument {
  id: string;
  uuid: string;
  name: string;
  origin: string | null;
  active: boolean;
  transfer: boolean;
  statuses: Set<string>;
  flags: Record<string, Record<string, unknown> | undefined>;
  /** V13. */
  changes: EffectChange[];
  /** `changes` : V14. */
  system: { stacks?: number | null; changes?: EffectChange[] };
  /** V14 : la durée préparée par Foundry. */
  duration?: { remaining?: number; expired?: boolean };
  parent: ActorDocument | ItemDocument | null;
  _source: { duration?: Partial<StateDuration>; start?: Partial<StateStart> | null };
  toObject(): Record<string, unknown>;
  clone(data: object, context?: object): EffectDocument;
  update(data: object, operation?: object): Promise<unknown>;
  updateSource(data: object): void;
}

export interface ItemDocument {
  documentName: 'Item';
  id: string;
  uuid: string;
  name: string;
  parent: ActorDocument | ItemDocument | null;
  system: { id?: string };
}

export interface Rate {
  readonly value: number;
  derived: number;
  override?: number | null;
  useOverride: boolean;
  bonus: number;
}

export interface ActorDocument {
  documentName: 'Actor';
  id: string | null;
  uuid: string;
  name: string;
  isOwner: boolean;
  isToken: boolean;
  effects: Iterable<EffectDocument> & { get(id: string): EffectDocument | undefined };
  flags: Record<string, Record<string, unknown> | undefined>;
  system: {
    immunities?: { condition?: Record<string, boolean | undefined> };
    movement?: Partial<Record<MovementMode, { rate: Rate }>>;
  };
  sheet?: { rendered?: boolean } | null;
  allApplicableEffects(): Iterable<EffectDocument>;
  prepareData(): void;
  reset(): void;
  render(force?: boolean): unknown;
  getDependentTokens(options?: { linked?: boolean }): TokenDocument[];
  createEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
  updateEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
  deleteEmbeddedDocuments(type: string, ids: string[], operation?: object): Promise<unknown[]>;
}

export interface TokenDocument {
  documentName: 'Token';
  uuid: string;
  actorId: string | null;
  actor: ActorDocument | null;
}

export interface StatusEffect {
  id: string;
  name: string;
  img: string;
  _id?: string;
  changes?: EffectChange[];
  system?: { changes?: EffectChange[] } & Record<string, unknown>;
  flags?: Record<string, Record<string, unknown> | undefined>;
}
