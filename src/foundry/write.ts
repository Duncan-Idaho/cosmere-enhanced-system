// Poser, retirer, remettre un état. Sans droit sur le personnage, le MJ actif le fait, par une requête de Foundry.
import type {
  ApplyStateOptions,
  Reason,
  RemoveStateOptions,
  StateChange,
  StateDuration,
  StateInstance,
  StateResult,
  StateStart,
  StatusId,
  UndoToken,
} from '../api/types';
import { MODULE_ID } from '../constants';
import { addChange } from '../states/contributions';
import { DEFINITIONS, isStatusId } from '../states/definitions';
import { buildValue, isValued, type ValueData } from '../states/values';
import { collectChanges } from './announce';
import { describeDuration } from './describe';
import { actorOf, config, generation, logError, translate, vocabulary } from './environment';
import { NO_START, readInstance, summarize } from './read';
import type { ActorDocument, EffectDocument } from './types';

export type WriteRequest =
  | { type: 'apply'; actor: string; status: StatusId; options: ApplyStateOptions }
  | { type: 'remove'; actor: string; target: string; options: RemoveStateOptions }
  | { type: 'restore'; undo: UndoToken };

const QUERY = `${MODULE_ID}.states`;
const MANUAL: Reason = { rule: 'manual' };

const refuse = (refused: (StateResult & { ok: false })['refused']): StateResult => ({
  ok: false,
  refused,
});

/** Rien à écrire : l'état est déjà comme demandé. */
const unchanged = (actor: ActorDocument, instance: StateInstance, reason: Reason): StateResult => ({
  ok: true,
  change: {
    actor: actor.uuid,
    status: instance.status,
    change: 'applied',
    before: instance,
    after: instance,
    wasActive: true,
    isActive: true,
    reason,
    user: game.user!.id,
    undo: null,
  },
});

/** Le résultat d'une écriture : son dernier changement pour cet état. */
function result(changes: StateChange[], status?: StatusId): StateResult {
  const change = changes.filter((change) => !status || change.status === status).at(-1);
  // Un hook d'un autre module a refusé l'écriture.
  return change ? { ok: true, change } : refuse('invalid');
}

/** La rencontre, le round, le tour en cours et le combattant du porteur. */
function currentStart(actor: ActorDocument): StateStart {
  const combats = [game.combat, ...game.combats!].filter((combat) => combat?.started);
  const own = (combat: Combat.Implementation) =>
    combat.combatants.find(
      (combatant) => (combatant.actor as { uuid?: string } | null)?.uuid === actor.uuid,
    );
  const combat = combats.find((combat) => own(combat!)) ?? combats[0];
  return {
    combat: combat?.id ?? null,
    combatant: (combat && own(combat)?.id) ?? null,
    round: combat?.round ?? null,
    turn: combat?.turn ?? null,
    time: game.time!.worldTime,
  };
}

const EXPIRIES = () => [
  ...['combatStart', 'combatEnd', 'roundStart', 'roundEnd', 'turnStart', 'turnEnd'],
  ...['rest', 'longRest', 'moveOrAttack'].map((event) => `${MODULE_ID}.${event}`),
];
const UNITS = ['rounds', 'turns', 'seconds', 'minutes', 'hours', 'days', 'months', 'years'];

function validDuration({ value, units, expiry }: StateDuration): boolean {
  return (
    (value === null || (Number.isInteger(value) && value >= 0)) &&
    UNITS.includes(units) &&
    (expiry === null || EXPIRIES().includes(expiry))
  );
}

/** Vrai si l'instance dit déjà la même chose : même fin, comptée sur le même combattant. */
const sameEnd = (instance: StateInstance, duration: StateDuration | null, start: StateStart) => {
  const { value, units, expiry } = instance.duration;
  if (!duration) return value === null && expiry === null;
  return (
    value === duration.value &&
    expiry === duration.expiry &&
    (value === null || units === duration.units) &&
    instance.start.combatant === start.combatant
  );
};

async function effectData(
  status: StatusId,
  options: ApplyStateOptions,
  value: ValueData | null,
  duration: StateDuration | null,
  start: StateStart,
): Promise<Record<string, unknown>> {
  const base = await config().ActiveEffect.documentClass.fromStatusEffect(status);
  const data = base.toObject() as Record<string, unknown> & {
    name: string;
    changes?: object[];
    system: { changes?: object[] } & Record<string, unknown>;
    flags: Record<string, Record<string, unknown>>;
  };
  const native = generation() >= 14;
  const flags = { ...data.flags[MODULE_ID] };
  if (options.origin) data.origin = options.origin;
  if (options.reason && options.reason.rule !== 'manual') flags.rule = options.reason.rule;
  if (DEFINITIONS[status].stackable) data.system.stacks = options.levels ?? 1;
  if (value) {
    data.name = `${data.name} [${value.bracket}]`;
    if (value.flag) flags.value = value.flag;
    if (value.change) {
      const target = native ? data.system : data;
      const change = addChange(generation(), value.change.key, value.change.value);
      target.changes = [...(target.changes ?? []), change];
    }
  }
  if (duration) {
    data.description = `<p>${describeDuration(duration, start)}</p>`;
    // `initiative` manque à dessein : Foundry 14 le complète.
    Object.assign(native ? data : flags, { duration, start });
  }
  data.flags = { ...data.flags, [MODULE_ID]: flags };
  return data;
}

/** L'effet d'un état sans valeur ni fin, à ranger dans un objet qui le portera (blessure). */
export const stateEffect = (status: StatusId, options: ApplyStateOptions) =>
  effectData(status, options, null, null, NO_START);

const own = (actor: ActorDocument, status: StatusId) =>
  [...actor.effects].filter((effect) => effect.statuses.has(status));

async function apply(
  actor: ActorDocument,
  status: StatusId,
  options: ApplyStateOptions,
): Promise<StateResult> {
  const definition = DEFINITIONS[status];
  const reason = options.reason ?? MANUAL;
  const levels = options.levels ?? 1;
  const value = isValued(status) ? buildValue(status, options.value, vocabulary()) : null;
  if (definition.valued && !value) return refuse('invalid');
  if (!Number.isInteger(levels) || levels < 1) return refuse('invalid');
  const asked = options.duration ?? definition.duration;
  const duration: StateDuration | null = asked
    ? { value: null, units: 'seconds', expiry: null, ...asked }
    : null;
  if (duration && !validDuration(duration)) return refuse('invalid');
  if (actor.system.immunities?.condition?.[status]) return refuse('immune');

  const start: StateStart = { ...currentStart(actor), ...options.start };
  const present = own(actor, status).filter((effect) => effect.active);
  if (definition.stackable && present[0]) {
    const [effect] = present;
    const stacks = (effect.system.stacks ?? 1) + levels;
    const update = { _id: effect.id, system: { stacks } };
    return result(
      await collectChanges(reason, (operation) =>
        actor.updateEmbeddedDocuments('ActiveEffect', [update], operation),
      ),
      status,
    );
  }
  if (!definition.valued) {
    const same = present
      .map((effect) => readInstance(effect, status))
      .find((instance) => sameEnd(instance, duration, start));
    if (same) return unchanged(actor, same, reason);
  }

  const data = await effectData(status, options, value, duration, start);
  // L'identifiant de la condition, tant qu'il est libre : c'est par lui que la fiche et la palette la retirent.
  const slot = actor.effects.get(data._id as string);
  if (slot?.active) data._id = foundry.utils.randomID();
  return result(
    await collectChanges(reason, async (operation) => {
      // Un effet expiré ou désactivé garde la place : il laisse la sienne.
      if (slot && !slot.active) {
        await actor.deleteEmbeddedDocuments('ActiveEffect', [slot.id], operation);
      }
      await actor.createEmbeddedDocuments('ActiveEffect', [data], { ...operation, keepId: true });
    }),
    status,
  );
}

async function remove(
  actor: ActorDocument,
  target: string,
  { levels, reason = MANUAL }: RemoveStateOptions,
): Promise<StateResult> {
  if (levels !== undefined && (!Number.isInteger(levels) || levels < 1)) return refuse('invalid');
  const status = isStatusId(target) ? target : undefined;
  const effects = status
    ? own(actor, status)
    : [...actor.effects].filter((effect) => effect.uuid === target);
  if (!effects.length) {
    const carried = status
      ? summarize(actor, status).instances.length > 0
      : [...actor.allApplicableEffects()].some((effect) => effect.uuid === target);
    return refuse(carried ? 'item' : 'absent');
  }

  let left = levels ?? Infinity;
  const updates: object[] = [];
  const deleted: string[] = [];
  for (const effect of effects) {
    if (left <= 0) break;
    const others = [...effect.statuses].filter((id) => id !== status);
    const stackable = [...effect.statuses].some(
      (id) => isStatusId(id) && DEFINITIONS[id].stackable,
    );
    const level = stackable ? (effect.system.stacks ?? 1) : 1;
    if (stackable && level > left) {
      updates.push({ _id: effect.id, system: { stacks: level - left } });
    } else if (status && others.length) updates.push({ _id: effect.id, statuses: others });
    else deleted.push(effect.id);
    left -= level;
  }
  return result(
    await collectChanges(reason, async (operation) => {
      if (updates.length) await actor.updateEmbeddedDocuments('ActiveEffect', updates, operation);
      if (deleted.length) await actor.deleteEmbeddedDocuments('ActiveEffect', deleted, operation);
    }),
    status,
  );
}

async function restore(actor: ActorDocument, { effect: data }: UndoToken): Promise<StateResult> {
  const {
    _id: id,
    statuses,
    system,
  } = data as {
    _id?: string;
    statuses?: string[];
    system?: { stacks?: number };
  };
  const status = statuses?.find(isStatusId);
  if (!id || !status) return refuse('invalid');
  const current = actor.effects.get(id);
  const back = current?.statuses.has(status) ? current : undefined;
  const stacks = system?.stacks;
  const whole = 'name' in data;
  // Déjà revenu : par cet effet, ou posé de nouveau autrement.
  if (back && (whole || stacks === undefined || (back.system.stacks ?? 1) >= stacks)) {
    return unchanged(actor, readInstance(back, status), MANUAL);
  }
  if (whole && !DEFINITIONS[status].valued) {
    const other = own(actor, status).find((effect) => effect.active);
    if (other) return unchanged(actor, readInstance(other, status), MANUAL);
  }
  const reason: Reason = { rule: 'manual', label: translate('CES.Restored') };
  return result(
    await collectChanges(reason, async (operation) => {
      if (whole && !current) {
        const operationData = { ...operation, keepId: true };
        await actor.createEmbeddedDocuments('ActiveEffect', [data], operationData);
      } else if (current) {
        const update = back
          ? { _id: id, system: { stacks } }
          : { _id: id, statuses: [...current.statuses, status] };
        await actor.updateEmbeddedDocuments('ActiveEffect', [update], operation);
      }
    }),
    status,
  );
}

function perform(actor: ActorDocument, request: WriteRequest): Promise<StateResult> {
  switch (request.type) {
    case 'apply':
      return apply(actor, request.status, request.options);
    case 'remove':
      return remove(actor, request.target, request.options);
    case 'restore':
      return restore(actor, request.undo);
  }
}

const actorIn = (request: WriteRequest) =>
  actorOf(request.type === 'restore' ? request.undo.actor : request.actor);

/** Écrit, ici ou chez le MJ actif. */
export async function write(request: WriteRequest): Promise<StateResult> {
  const actor = actorIn(request);
  if (actor.isOwner) return perform(actor, request);
  const gm = game.users!.activeGM as unknown as {
    query(name: string, data: object, options: object): Promise<StateResult>;
  } | null;
  if (!gm) return refuse('noGM');
  return gm.query(QUERY, request, { timeout: 30_000 });
}

export function registerQuery(): void {
  config().queries[QUERY] = async (request: WriteRequest) => {
    if (!game.user!.isGM) return refuse('noGM');
    if (request.type === 'apply' && !isStatusId(request.status)) return refuse('invalid');
    try {
      return await perform(actorIn(request), request);
    } catch (error) {
      logError('states query', error);
      throw error;
    }
  };
}

/** Le nom d'un état à valeur suit sa valeur, tant qu'il n'a pas été changé à la main. */
export function renameWithValue(effect: EffectDocument, data: Record<string, unknown>): void {
  if ('name' in data || !affectsValue(data)) return;
  const status = [...effect.statuses].filter(isStatusId).find(isValued);
  if (!status) return;
  const bracket = (value: unknown) => buildValue(status, value, vocabulary())?.bracket;
  const next = effect.clone(foundry.utils.deepClone(data), { keepId: true });
  const before = bracket(readInstance(effect, status).value);
  const after = bracket(readInstance(next, status).value);
  if (!after || after === before) return;
  data.name = `${effect.name.replace(/\s*\[[^\]]*\]/, '')} [${after}]`;
}

const affectsValue = (data: Record<string, unknown>) => {
  const { flags, changes, system } = foundry.utils.expandObject(data) as {
    flags?: Record<string, { value?: unknown } | undefined>;
    changes?: unknown;
    system?: { changes?: unknown };
  };
  return !!(flags?.[MODULE_ID]?.value || changes || system?.changes);
};
