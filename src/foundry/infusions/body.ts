// Ce que l'infusion fait à sa cible (`on: 'infuse'`, docs/api.md, § 11) : les effets que l'action range pour elle, ou que le
// catalogue décrit, réunis dans l'unique effet de l'infusion.
import type { ActionRule, EffectTemplate } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { contributionChanges, type EffectChange } from '../../states/contributions';
import { catalogApi, usedEffects } from '../catalog';
import { generation } from '../environment';
import { standsFor } from '../talents';
import type { ActorDocument, ItemDocument } from '../types';
import { itemStateEffect } from '../write';

export interface Body {
  statuses: string[];
  changes: EffectChange[];
  description?: string;
  flags: Record<string, unknown>;
}

export interface Data {
  statuses?: string[];
  changes?: EffectChange[];
  system?: { changes?: EffectChange[] };
  description?: string;
  flags?: Record<string, Record<string, unknown> | undefined>;
}

/** Le drapeau d'un effet rangé, sans ce qui dit quand le poser ni sa durée : les points sont la durée. */
const STORED = ['apply', 'copied', 'duration', 'start', 'phase'];

export function bodyOf(data: Data): Body {
  const flags = Object.entries(data.flags?.[MODULE_ID] ?? {}).filter(
    ([key]) => !STORED.includes(key),
  );
  return {
    statuses: data.statuses ?? [],
    changes: (generation() >= 14 ? data.system?.changes : data.changes) ?? [],
    ...(data.description ? { description: data.description } : {}),
    flags: Object.fromEntries(flags),
  };
}

export async function described({ status, value, changes = {} }: EffectTemplate): Promise<Body> {
  const own = status
    ? bodyOf((await itemStateEffect(status, { value: value ?? undefined }, null)) as Data)
    : bodyOf({});
  return { ...own, changes: [...own.changes, ...contributionChanges(changes, generation())] };
}

/**
 * Une action d'un livre dont l'entrée ne dit pas ce que fait l'infusion, mais qui range un effet coupé que le joueur devait
 * activer à la main (*Hardened Defense*) : c'est lui. Il peut être sur le talent qui contient l'action.
 */
function switched(item: ItemDocument): Body[] {
  const { parent } = item;
  for (const source of [item, ...(parent?.documentName === 'Item' ? [parent] : [])]) {
    const found = [...(source.effects ?? [])].filter(
      ({ transfer, disabled }) => transfer && disabled,
    );
    if (found.length) return found.map((effect) => bodyOf(effect.toObject() as Data));
  }
  return [];
}

/** `null` : l'action n'en dit rien, l'infusion est un effet nu. Certains effets dépendent des talents de l'auteur. */
export async function infusionBody(
  item: ItemDocument | null,
  author: ActorDocument,
): Promise<Body | null> {
  const rule = item && (catalogApi.find(item as never) as (ActionRule & { from: string }) | null);
  if (!item || !rule) return null;
  const stored = rule.from === 'item' ? usedEffects(item) : [];
  const bodies: Body[] = [];
  for (const [index, template] of (rule.applies ?? []).entries()) {
    if (template.on !== 'infuse' || !standsFor(template, author)) continue;
    const effect = stored[index];
    bodies.push(effect ? bodyOf(effect.toObject() as Data) : await described(template));
  }
  const silent = rule.infuses && !rule.applies?.some(({ on }) => on === 'infuse');
  if (silent && rule.from !== 'item') bodies.push(...switched(item));
  if (!bodies.length) return null;
  const description = bodies.flatMap((body) => body.description ?? []).join('');
  return {
    statuses: [...new Set(bodies.flatMap(({ statuses }) => statuses))],
    changes: bodies.flatMap(({ changes }) => changes),
    ...(description ? { description } : {}),
    flags: Object.assign({}, ...bodies.map(({ flags }) => flags)) as Record<string, unknown>,
  };
}
