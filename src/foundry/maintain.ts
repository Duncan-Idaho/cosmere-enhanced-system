// Règle `action.maintain` : au dernier tour d'un effet qui se maintient, son porteur peut le prolonger en réutilisant
// l'action. En auto, la fenêtre du début du tour le propose (infusions/upkeep.ts) ; en manuel, une annonce `due` par action.
// Le système fait payer l'usage et montre sa carte.
import type { RuleEvent, RuleRequest } from '../api/types';
import { MODULE_ID } from '../constants';
import { maintainPosed } from './action-apply';
import { actorOf, hooks, resolve, translate } from './environment';
import { maintainedBy } from './maintained';
import { play, registerRule } from './rules';
import type { ActorDocument, ItemDocument } from './types';

const RULE = 'action.maintain';

/** Ce que cet usage porte dans ses options : il maintient, et dit s'il a eu lieu. */
interface Mark {
  maintain: true;
  used: boolean;
}
type User = ActorDocument & { useItem(item: ItemDocument, options: object): Promise<unknown> };

const markOf = (options: object | undefined): Mark | null => {
  const mark = (options as Record<string, Partial<Mark> | undefined> | undefined)?.[MODULE_ID];
  return mark?.maintain ? (mark as Mark) : null;
};

/** Un usage que la règle fait elle-même : `action.use` n'a rien à y ajouter. */
export const isMaintaining = (options: object | undefined): boolean => !!markOf(options);

const itemIn = ({ data }: RuleRequest): ItemDocument | null => {
  const found =
    typeof data.item === 'string' && (resolve(data.item) as unknown as ItemDocument | null);
  return found && found.documentName === 'Item' ? found : null;
};

/** Le nom des effets que cette action maintient, à défaut le sien. */
export const maintainedName = (actor: ActorDocument, item: ItemDocument): string => {
  const names = maintainedBy(actor, item.uuid).map(({ name }) => name);
  return names.length ? `${item.name} (${names.join(', ')})` : item.name;
};

async function maintain(request: RuleRequest) {
  const actor = actorOf(request.actor);
  const item = itemIn(request);
  if (!item) return null;
  const effect = maintainedName(actor, item);
  const mark: Mark = { maintain: true, used: false };
  await (actor as User).useItem(item, { [MODULE_ID]: mark });
  // Refusé par le système ou un module, qui l'a déjà dit ; ou fini pendant la fenêtre de dépense.
  if (!mark.used || !(await maintainPosed(actor, item))) return null;
  return { label: translate(`CES.Rules.${RULE}.Done`, { name: actor.name, effect }) };
}

export const maintainRequest = (
  actor: ActorDocument,
  item: string,
  more: Pick<RuleRequest, 'combat' | 'combatant'> = {},
): RuleRequest => ({ rule: RULE, actor: actor.uuid, ...more, data: { item } });

export const maintainLabel = (actor: ActorDocument, item: ItemDocument): string =>
  translate(`CES.Rules.${RULE}.Due`, {
    name: actor.name,
    effect: maintainedName(actor, item),
  });

/** Choisi dans la fenêtre du tour : joué quel que soit le mode. */
export const maintainNow = (actor: ActorDocument, item: ItemDocument): Promise<RuleEvent | null> =>
  play(maintainRequest(actor, item.uuid), maintainLabel(actor, item));

export function registerMaintain(): void {
  registerRule(RULE, {
    applies: (request) => {
      const item = itemIn(request);
      return !!item && maintainedBy(actorOf(request.actor), item.uuid).length > 0;
    },
    // Chez qui clique : la fenêtre de dépense du système est à lui.
    byClicker: true,
    play: maintain,
  });
  hooks().on('cosmere-rpg.useItem', (_item: ItemDocument, options?: object) => {
    const mark = markOf(options);
    if (mark) mark.used = true;
  });
}
