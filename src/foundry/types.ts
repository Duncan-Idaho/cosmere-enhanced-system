// Ce que le socle lit des documents de Foundry et du système, dans les deux générations.
import type { MovementMode, StateDuration, StateStart } from '../api/types';
import type { EffectChange } from '../states/contributions';

export interface EffectDocument {
  id: string;
  uuid: string;
  name: string;
  img?: string;
  origin: string | null;
  description?: string;
  active: boolean;
  disabled: boolean;
  transfer: boolean;
  statuses: Set<string>;
  flags: Record<string, Record<string, unknown> | undefined>;
  /** V13. */
  changes: EffectChange[];
  /** `changes` : V14. */
  system: { stacks?: number | null; changes?: EffectChange[] };
  /** V14 : la durée préparée par Foundry. */
  duration?: { remaining?: number; expired?: boolean; expiry?: string | null };
  parent: ActorDocument | ItemDocument | null;
  _source: {
    disabled: boolean;
    duration?: Partial<StateDuration>;
    start?: Partial<StateStart> | null;
  };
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
  img?: string;
  parent: ActorDocument | ItemDocument | null;
  system: {
    id?: string;
    modality?: string | null;
    equipped?: boolean;
    attack?: { type?: string; range?: { value?: number | null } | null };
    damage?: { formula?: string | null; type?: string | null };
    skillTest?: { resolvedSkill?: string | null; opportunity?: number | null };
    description?: { value?: string | null };
    activation?: { type?: string | null };
  };
  type: string;
  flags?: Record<string, Record<string, unknown> | undefined>;
  effects?: Iterable<EffectDocument>;
  /** Du système : les actions rangées dans l'objet. */
  items?: Iterable<ItemDocument>;
  isTraitActive?(trait: string): boolean;
  update(data: object, operation?: object): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
  updateEmbeddedDocuments(type: string, data: object[], operation?: object): Promise<unknown[]>;
  deleteEmbeddedDocuments(type: string, ids: string[], operation?: object): Promise<unknown[]>;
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
  type: string;
  isOwner: boolean;
  hasPlayerOwner?: boolean;
  isToken: boolean;
  /** D'un jeton non lié : son jeton. */
  token?: TokenDocument | null;
  effects: Iterable<EffectDocument> & { get(id: string): EffectDocument | undefined };
  flags: Record<string, Record<string, unknown> | undefined>;
  system: {
    immunities?: { condition?: Record<string, boolean | undefined> };
    resources?: {
      hea?: { value: number };
      inv?: { value?: number; max?: number | { value?: number } };
    };
    movement?: Partial<Record<MovementMode, { rate: Rate }>>;
    skills?: Record<string, { rank?: number; mod?: number | { value?: number } } | undefined>;
  };
  sheet?: { rendered?: boolean } | null;
  statuses: Set<string>;
  items: Iterable<ItemDocument>;
  getMode?(modality: string): unknown;
  setMode?(modality: string, mode: string): Promise<unknown>;
  getActiveTokens(linked?: boolean, document?: boolean): TokenDocument[];
  allApplicableEffects(): Iterable<EffectDocument>;
  update(data: object, operation?: object): Promise<unknown>;
  getRollData(): object;
  /** Du système : les dégâts subis, avec sa carte et son annulation. */
  applyDamage(instances: { amount: number; type: string }[]): Promise<unknown>;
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
  disposition: number;
  hidden: boolean;
  x: number;
  y: number;
  elevation: number;
  width: number;
  height: number;
  /** Les données enregistrées : pendant l'animation d'un déplacement, `x` et `y` du document sont en route. */
  _source?: Partial<Pick<TokenDocument, 'x' | 'y' | 'elevation' | 'width' | 'height'>>;
  parent: SceneDocument | null;
  object?: { controlled?: boolean } | null;
}

export interface SceneDocument {
  grid: { size: number; distance: number };
  tokens: Iterable<TokenDocument>;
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

export interface CombatantDocument {
  id: string;
  name: string;
  actor: ActorDocument | null;
  token: TokenDocument | null;
  hidden: boolean;
  /** Du système : un adversaire au rôle de boss a deux tours par round. */
  isBoss?: boolean;
  turnSpeed?: string;
  bossFastActivated?: boolean;
  /** Du système : il a pris son tour dans ce round. */
  activated?: boolean;
  /** V14. */
  roundJoined?: number | null;
  flags: Record<string, Record<string, unknown> | undefined>;
  update(data: object, operation?: object): Promise<unknown>;
}

export interface CombatDocument {
  id: string;
  started: boolean;
  round: number;
  turn: number | null;
  combatant?: CombatantDocument | null;
  combatants: Iterable<CombatantDocument> & { get(id: string): CombatantDocument | undefined };
}
