// Le traitement général de `action.use` (docs/api.md, § 7) : les états retirés et les effets posés, d'après ce que rend
// `catalog.find`. Jouée chez qui utilise l'action, ou chez le MJ actif s'il faut écrire sur un personnage que ce joueur
// ne possède pas ; sans MJ actif, ces personnages-là sont laissés.
import type {
  ActionRule,
  EffectTemplate,
  Reason,
  StateChange,
  StateDuration,
  StateStart,
  StatusId,
} from '../api/types';
import { MODULE_ID } from '../constants';
import { empty, type Parts, type RuleSource, type Selection } from '../rules/action-use';
import { addChange, contributionChanges, type EffectChange } from '../states/contributions';
import { wholeDuration } from '../states/expiry';
import { isStatusId } from '../states/definitions';
import { isValued } from '../states/values';
import { collectChanges } from './announce';
import { catalogApi, partsOf, usedEffects } from './catalog';
import { markReplaced } from './duplicates';
import { alertNoGM, noGM } from './no-gm';
import { actorOf, config, generation, logError, resolve } from './environment';
import { changesOf, healthOf, readDuration, setHealth, statusesOf, summarize } from './read';
import { anchor, currentStart, phaseFlag } from './start';
import type { ActorDocument, EffectDocument, ItemDocument } from './types';
import { write } from './write';

export interface ApplyData {
  item: string;
  /** Les UUID des personnages visés au moment de l'usage. */
  targets: string[];
  /** Seulement ce qui suit la règle, ou seulement ce qui est proposé ; absent : tout. */
  only?: keyof Parts;
}

type Rule = ActionRule & { from: RuleSource };

/** Il reste quelque chose à faire sur quelqu'un : un effet ou un retrait qui vise les cibles en demande. */
function useful(rule: ActionRule, { applies, removes }: Selection, targets: string[]): boolean {
  return (
    applies.some((index) => rule.applies![index]!.target === 'self' || targets.length > 0) ||
    removes.some((index) => rule.removes![index]!.from === 'self' || targets.length > 0)
  );
}

/** Ce que l'usage d'une action demande à la règle, chez qui l'utilise ; `null` : rien à faire. */
export function planApply(
  item: ItemDocument,
): { follow: ApplyData | null; offered: ApplyData | null } | null {
  const rule = catalogApi.find(item as never) as Rule | null;
  if (!rule?.applies?.length && !rule?.removes?.length) return null;
  const targets = [...game.user!.targets].flatMap((token) => {
    const actor = token.actor as unknown as ActorDocument | null;
    return actor ? [actor.uuid] : [];
  });
  const parts = partsOf(rule, item);
  const data = (only: keyof Parts): ApplyData | null =>
    !empty(parts[only]) && useful(rule, parts[only], targets)
      ? { item: item.uuid, targets, only }
      : null;
  return { follow: data('follow'), offered: data('offered') };
}

const TURN_EVENTS: readonly string[] = ['turnStart', 'turnEnd'];

/**
 * Un effet sans état, compté en tours, hors de toute rencontre : rien ne le finirait (le −5 de « Se relever » ne vaut
 * qu'en combat).
 */
const endless = (statuses: StatusId[], duration: StateDuration, start: StateStart) =>
  !statuses.length && TURN_EVENTS.includes(duration.expiry ?? '') && !start.combatant;

/** La pose : le combattant qui compte est celui du porteur, ou de qui agit (`turnOf: 'origin'`). */
function startFor(
  recipient: ActorDocument,
  user: ActorDocument,
  { turnOf, duration }: EffectTemplate,
): StateStart {
  const own = currentStart(recipient, duration);
  return turnOf === 'origin' ? { ...own, combatant: currentStart(user, duration).combatant } : own;
}

type EffectData = Record<string, unknown> & {
  flags?: Record<string, Record<string, unknown> | undefined>;
};

/** La durée d'un effet copié, à sa place dans chaque génération. */
function timed(data: EffectData, duration: StateDuration, start: StateStart): EffectData {
  if (duration.value === null && !duration.expiry) return data;
  const posed = anchor(duration, start);
  const native = generation() >= 14;
  const own = {
    ...data.flags?.[MODULE_ID],
    ...phaseFlag(posed.duration, posed.start),
    ...(native ? {} : posed),
  };
  return { ...data, ...(native ? posed : {}), flags: { ...data.flags, [MODULE_ID]: own } };
}

/**
 * La durée d'un effet rangé dans une action. Un objet écrit en Foundry 13 la garde dans le drapeau : la 13 n'a pas le
 * champ natif, qui reste vide quand le monde passe en 14.
 */
function storedDuration(effect: EffectDocument): StateDuration {
  const read = readDuration(effect);
  const flag = effect.flags[MODULE_ID]?.duration as Partial<StateDuration> | undefined;
  return read.value === null && !read.expiry && flag ? wholeDuration(flag) : read;
}

/** La copie d'un effet rangé dans une action, prête à créer ; `null` s'il n'a pas lieu d'être. */
export function effectCopy(
  effect: EffectDocument,
  origin: string,
  start: StateStart,
): EffectData | null {
  const statuses = statusesOf(effect);
  const duration = storedDuration(effect);
  if (endless(statuses, duration, start)) return null;
  const data = effect.toObject() as EffectData;
  const own: Record<string, unknown> = { ...data.flags?.[MODULE_ID], applied: effect.id };
  delete own.apply;
  return timed(
    {
      ...data,
      _id: foundry.utils.randomID(),
      origin,
      transfer: false,
      flags: { ...data.flags, [MODULE_ID]: own },
    },
    duration,
    start,
  );
}

/** L'identifiant de la condition, tant qu'il est libre : le système l'exige d'un effet à un seul état. */
export function idFor(recipient: ActorDocument, status: StatusId): string | undefined {
  const condition = [...config().statusEffects].find(({ id }) => id === status)?._id;
  return condition && !recipient.effects.get(condition) ? condition : undefined;
}

async function copyOnto(
  recipient: ActorDocument,
  effect: EffectDocument,
  start: StateStart,
  reason: Reason,
): Promise<{ done: boolean; changes: StateChange[] }> {
  const statuses = statusesOf(effect);
  if (statuses.some((status) => recipient.system.immunities?.condition?.[status])) {
    return { done: false, changes: [] };
  }
  const data = effectCopy(effect, reason.item!, start);
  if (!data) return { done: false, changes: [] };
  if (statuses.length === 1) data._id = idFor(recipient, statuses[0]!) ?? data._id;
  // Réutiliser l'action refait l'effet : il ne s'ajoute pas au précédent.
  const previous = [...recipient.effects].filter(
    (other) => other.origin === reason.item && other.flags[MODULE_ID]?.applied === effect.id,
  );
  const changes = await collectChanges(reason, async (operation) => {
    if (previous.length) {
      const ids = previous.map(({ id }) => id);
      await recipient.deleteEmbeddedDocuments('ActiveEffect', ids, operation);
    }
    await recipient.createEmbeddedDocuments('ActiveEffect', [data], { ...operation, keepId: true });
  });
  return { done: true, changes };
}

/** Les changements dits par une entrée, sur l'effet posé. */
function described({ changes = {} }: EffectTemplate): EffectChange[] {
  return contributionChanges(changes, generation());
}

async function addChanges(
  recipient: ActorDocument,
  effectUuid: string,
  template: EffectTemplate,
  reason: Reason,
): Promise<StateChange[]> {
  const added = described(template);
  const effect = [...recipient.effects].find(({ uuid }) => uuid === effectUuid);
  if (!added.length || !effect) return [];
  const merged = added.reduce(
    (all, change) => [...all, addChange(generation(), change.key, change.value)],
    changesOf(effect),
  );
  const update =
    generation() >= 14
      ? { _id: effect.id, system: { changes: merged } }
      : { _id: effect.id, changes: merged };
  return collectChanges(reason, (operation) =>
    recipient.updateEmbeddedDocuments('ActiveEffect', [update], operation),
  );
}

/** Une entrée du catalogue : un état posé comme par l'API, ou un effet sans état. */
async function pose(
  recipient: ActorDocument,
  template: EffectTemplate,
  item: ItemDocument,
  start: StateStart,
  reason: Reason,
  earlier: Set<string>,
): Promise<{ done: boolean; changes: StateChange[] }> {
  const { status, value } = template;
  if (!status) {
    const duration = wholeDuration(template.duration ?? {});
    if (endless([], duration, start)) return { done: false, changes: [] };
    const data = timed(
      {
        name: template.name ?? item.name,
        img: item.img ?? 'icons/svg/aura.svg',
        origin: reason.item,
        flags: { [MODULE_ID]: { rule: reason.rule } },
        ...(generation() >= 14
          ? { system: { changes: described(template) } }
          : { changes: described(template) }),
      },
      duration,
      start,
    );
    const changes = await collectChanges(reason, (operation) =>
      recipient.createEmbeddedDocuments('ActiveEffect', [data], operation),
    );
    return { done: true, changes };
  }
  // Un état à valeur posé par un usage d'avant est refait, et non doublé ; une action peut en poser plusieurs.
  if (isStatusId(status) && isValued(status)) {
    for (const effect of [...recipient.effects]) {
      if (!earlier.has(effect.uuid) || !effect.statuses.has(status)) continue;
      // Une seule fois : l'état reposé reprend l'identifiant de la condition, donc le même UUID.
      earlier.delete(effect.uuid);
      await write({
        type: 'remove',
        actor: recipient.uuid,
        target: effect.uuid,
        options: { reason },
      });
    }
  }
  const result = await write({
    type: 'apply',
    actor: recipient.uuid,
    status,
    options: {
      value,
      origin: reason.item,
      reason,
      start,
      ...(template.duration ? { duration: wholeDuration(template.duration) } : {}),
    },
  });
  if (!result.ok) return { done: false, changes: [] };
  const extra = await addChanges(recipient, result.change.after?.effect ?? '', template, reason);
  return { done: true, changes: [result.change, ...extra] };
}

function union({ follow, offered }: Parts): Selection {
  return {
    applies: [...follow.applies, ...offered.applies].sort((a, b) => a - b),
    removes: [...follow.removes, ...offered.removes].sort((a, b) => a - b),
  };
}

function aimed(targets: string[]): ActorDocument[] {
  return targets.flatMap((uuid) => {
    try {
      return [actorOf(uuid)];
    } catch (error) {
      logError('action use', error);
      return [];
    }
  });
}

// Sans MJ actif, un joueur ne peut pas écrire sur la cible d'un autre.
const recipientsOf = (where: 'self' | 'targets', actor: ActorDocument, targets: string[]) =>
  where === 'self' ? [actor] : aimed(targets).filter(({ isOwner }) => isOwner);

/** Les cibles que l'action aurait changées et qui sont laissées : le dire. */
async function alertLeft(
  item: ItemDocument,
  rule: ActionRule,
  { applies, removes }: Selection,
  targets: string[],
): Promise<void> {
  if (!noGM()) return;
  const applied = applies.some((index) => rule.applies![index]!.target === 'targets');
  const left = aimed(targets).filter(
    (target) =>
      !target.isOwner &&
      (applied ||
        removes.some((index) => {
          const { status, from } = rule.removes![index]!;
          return from === 'targets' && summarize(target, status).instances.length > 0;
        })),
  );
  if (!left.length) return;
  await alertNoGM({
    cause: 'action',
    key: `action:${item.uuid}:${left.map(({ uuid }) => uuid)}`,
    actors: left,
    data: { item: item.name },
  });
}

/** Les personnages visés, si ce que la demande retient de l'action agit sur eux. */
export function reachOf({ item: uuid, targets = [], only }: ApplyData): string[] {
  const item = resolve(uuid) as unknown as ItemDocument | null;
  const rule = item && (catalogApi.find(item as never) as Rule | null);
  if (!item || !rule) return [];
  const parts = partsOf(rule, item);
  const { applies, removes } = only ? parts[only] : union(parts);
  const aims =
    applies.some((index) => rule.applies![index]!.target === 'targets') ||
    removes.some((index) => rule.removes![index]!.from === 'targets');
  return aims ? targets : [];
}

/** Les effets que des usages d'avant ont posés sur ces personnages. */
const posedBy = (item: string, recipients: ActorDocument[]): Set<string> =>
  new Set(
    recipients.flatMap((recipient) =>
      [...recipient.effects].filter(({ origin }) => origin === item).map(({ uuid }) => uuid),
    ),
  );

/** Fait ce que dit la demande ; `null` : plus rien n'est à faire. */
export async function playApply(
  actor: ActorDocument,
  data: Record<string, unknown>,
): Promise<StateChange[] | null> {
  const { item: uuid, targets = [], only } = data as unknown as ApplyData;
  const item = resolve(uuid) as unknown as ItemDocument | null;
  if (!item) return null;
  const rule = catalogApi.find(item as never) as Rule | null;
  if (!rule) return null;
  const parts = partsOf(rule, item);
  const selection = only ? parts[only] : union(parts);
  const reason: Reason = { rule: 'action.use', label: item.name, item: uuid };
  const effects = rule.from === 'item' ? usedEffects(item) : [];
  await alertLeft(item, rule, selection, targets);

  let acted = false;
  const changes: StateChange[] = [];
  const keep = (done: boolean, added: StateChange[]) => {
    acted ||= done;
    changes.push(...added);
  };

  for (const index of selection.removes) {
    const { status, from } = rule.removes![index]!;
    for (const recipient of recipientsOf(from, actor, targets)) {
      if (!summarize(recipient, status).instances.length) continue;
      // Reprendre conscience : qui retire son propre Unconscious récupère 1 de santé s'il est à 0.
      const regains = from === 'self' && status === 'unconscious' && healthOf(recipient) <= 0;
      const result = await write({
        type: 'remove',
        actor: recipient.uuid,
        target: status,
        options: { reason, regains },
      });
      if (!result.ok) continue;
      keep(true, [result.change]);
      // Après le retrait : `health.recover`, au passage au-dessus de 0, n'a plus rien à faire.
      if (regains) await setHealth(recipient, 1);
    }
  }
  const recipients = selection.applies.flatMap((index) =>
    recipientsOf(rule.applies![index]!.target, actor, targets),
  );
  const earlier = posedBy(uuid, recipients);
  for (const index of selection.applies) {
    const template = rule.applies![index]!;
    for (const recipient of recipientsOf(template.target, actor, targets)) {
      const start = startFor(recipient, actor, template);
      const effect = effects[index];
      const posed = effect
        ? await copyOnto(recipient, effect, start, reason)
        : await pose(recipient, template, item, start, reason, earlier);
      keep(posed.done, posed.changes);
    }
  }
  if (acted) await markReplaced(item, actor);
  return acted ? changes : null;
}
