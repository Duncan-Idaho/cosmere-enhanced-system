// Ce que le MJ corrige ou crée à la main dans la fenêtre d'effet (issue #140). L'investiture de l'auteur ne bouge jamais, et
// ce qui est saisi ailleurs dans la fenêtre (`data`) est enregistré d'une même écriture.
import type { InfusionResult, InfusionUpkeep, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { namedFor, readInfusionData, renamed } from '../../infusions/data';
import { translate } from '../environment';
import type { ActorDocument, EffectDocument } from '../types';
import { startOf } from './clock';
import { announced, type Mark } from './operation';
import { hostActor, readInfusion } from './read';
import { exclusive, finish, register, without } from './write';

const FLAG = `flags.${MODULE_ID}.infusion`;

/** Ce que la fenêtre enregistre de ses propres champs. */
export type Entered = Record<string, unknown> & { name?: string };

export interface Correction {
  /** 0 : l'infusion finit. */
  points?: number;
  upkeep?: InfusionUpkeep;
}

const invalid: InfusionResult = { ok: false, refused: 'invalid' };

async function write(
  effect: EffectDocument,
  data: object,
  label: string,
  mark: Mark,
): Promise<InfusionResult> {
  const reason: Reason = { rule: 'manual', label: translate(`CES.Infusions.Edit.${label}`) };
  const change = await announced(reason, mark, (operation) => effect.update(data, operation));
  return change ? { ok: true, change } : invalid;
}

/** `null` : rien à annoncer, les points n'ont pas changé. */
export const correct = (
  effect: EffectDocument,
  data: Entered,
  { points, upkeep }: Correction,
): Promise<InfusionResult | null> =>
  exclusive(async () => {
    // Relue : une dépense a pu passer pendant la saisie.
    const before = readInfusion(effect);
    if (!before) return { ok: false, refused: 'absent' };
    const counted = points !== undefined && before.points !== null && points !== before.points;
    if (counted && points === 0) {
      return finish(before, { rule: 'manual', label: translate('CES.Infusions.Edit.Corrected') });
    }
    const changes = {
      ...data,
      ...(upkeep ? { [`${FLAG}.upkeep`]: upkeep } : {}),
      ...(upkeep && !upkeep.free && before.upkeep.free ? without(`${FLAG}.upkeep`, 'free') : {}),
    };
    if (!counted) {
      await effect.update(changes);
      return null;
    }
    const name = renamed(data.name ?? effect.name, before.points, points);
    return write(effect, { ...changes, name, [`${FLAG}.points`]: points }, 'Corrected', {
      change: 'points',
      id: before.id,
      before,
      delta: points - before.points!,
    });
  });

export interface Creation {
  author: ActorDocument;
  surge: string;
  /** Sans effet sur soi : l'auteur l'entretient. */
  points: number;
  upkeep: InfusionUpkeep;
}

/** Sur soi : l'effet est sur l'auteur lui-même, pas dans un de ses objets. */
export const isOnSelf = (effect: EffectDocument, author: string): boolean =>
  effect.parent?.documentName === 'Actor' && effect.parent.uuid === author;

/** Fait d'un effet ordinaire une infusion : il reste où il est, avec ce qu'il fait. */
export const convert = (
  effect: EffectDocument,
  data: Entered,
  { author, surge, points: given, upkeep }: Creation,
): Promise<InfusionResult> =>
  exclusive(async () => {
    const host = hostActor(effect);
    if (!host || readInfusion(effect)) return invalid;
    const self = isOnSelf(effect, author.uuid);
    const points = self ? null : given;
    const infusion = readInfusionData({
      id: foundry.utils.randomID(),
      author: author.uuid,
      surge,
      target: effect.parent!.documentName === 'Item' ? 'item' : self ? 'self' : 'character',
      points,
      upkeep,
      progress: 0,
      last: startOf(author.uuid, host.uuid),
    });
    if (!infusion) return invalid;
    const name = namedFor(data.name ?? effect.name, points);
    const result = await write(effect, { ...data, name, [FLAG]: infusion }, 'Created', {
      change: 'infused',
      id: infusion.id,
      before: null,
      delta: points ?? 0,
    });
    if (result.ok) await register(author, infusion.id, effect.uuid);
    return result;
  });
