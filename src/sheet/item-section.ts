// La section de la fiche d'objet, dans l'onglet des effets : ce que le socle fera de l'objet à son usage et d'où vient la
// règle ; le MJ, sur un objet modifiable, l'écrit à la souris.
import type { ActionRule, EffectApplication } from '../api/types';
import { MODULE_ID } from '../constants';
import { inheritedRule, ruleOf } from '../foundry/catalog';
import { logError } from '../foundry/environment';
import type { EffectDocument } from '../foundry/types';
import { duplicated } from '../rules/duplicates';
import type { RuleSource } from '../rules/action-use';
import { changesOf } from '../foundry/read';
import { button, element, input, section, select, text } from './dom';
import {
  actionFlag,
  copyRule,
  removeWritten,
  setApply,
  writeFlag,
  type WritableItem,
} from './item-rule';
import { addEntry, entriesOf, ENTRY_KINDS, removeEntry, setRank, type Entry } from './rule-edit';
import { applyLine, otherLines } from './rule-lines';
import { skillOptions, statusOptions, words } from './words';

export interface ItemApplication {
  document: WritableItem;
  element: HTMLElement;
  isEditable: boolean;
}

type Rule = ActionRule & { from: RuleSource };

const fail = (error: unknown) => {
  ui.notifications!.warn(text('Failed'));
  logError('sheet, item section', error);
};

const applyOf = (effect: EffectDocument) =>
  effect.flags[MODULE_ID]?.apply as EffectApplication | undefined;

/** Une ligne de la liste, avec au besoin de quoi la retirer. */
function line(list: HTMLElement, content: string, remove?: () => Promise<unknown>): void {
  const item = element('li', 'ces-line');
  item.append(element('span', '', content));
  if (remove) item.append(button(text('RemoveEntry'), 'xmark', remove, fail));
  list.append(item);
}

const entryLine = ({ kind, status, by }: Entry) =>
  text(`Entry.${kind}`, { status: words().status(status) }) + (by ? ` · ${text('PosedBy')}` : '');

function ruleList(item: WritableItem, rule: Rule, editable: boolean): HTMLElement {
  const list = element('ul', 'ces-rule');
  const flag = actionFlag(item);
  const speech = words();
  // Ce qu'on retire ne vient que de l'objet : les lignes écrites sont celles du drapeau.
  const written = editable && rule.from === 'item';
  for (const effect of rule.applies ?? []) line(list, applyLine(speech, effect));
  for (const entry of entriesOf(rule)) {
    const remove = written ? () => writeFlag(item, removeEntry(flag, entry)) : undefined;
    line(list, entryLine(entry), remove);
  }
  const rank = rule.requires?.skillRank;
  if (rank) {
    const content = text('Rank', { skill: speech.skill(rank.skill), min: String(rank.min) });
    line(list, content, written ? () => writeFlag(item, setRank(flag, null)) : undefined);
  }
  for (const content of otherLines(speech, rule)) line(list, content);
  if (!list.childElementCount) line(list, text('Nothing'));
  return list;
}

function entryForm(item: WritableItem): HTMLElement {
  const row = element('div', 'ces-row ces-add-entry');
  const kind = select(
    'kind',
    ENTRY_KINDS.map((id): [string, string] => [id, text(`Kinds.${id}`)]),
  );
  const status = select('status', statusOptions());
  const add = () => {
    const entry = { kind: kind.value, status: status.value } as Entry;
    return writeFlag(item, addEntry(actionFlag(item), entry));
  };
  row.append(kind, status, button(text('AddEntry'), 'plus', add, fail));
  return row;
}

function rankForm(item: WritableItem): HTMLElement {
  const row = element('div', 'ces-row ces-add-rank');
  const rank = actionFlag(item).requires?.skillRank;
  const skill = select('skill', skillOptions(), rank?.skill);
  const min = input('min', 'number');
  min.min = '1';
  min.step = '1';
  min.value = String(rank?.min ?? 1);
  const add = async () => {
    const value = Number(min.value);
    if (!Number.isInteger(value) || value < 1) return;
    await writeFlag(item, setRank(actionFlag(item), { skill: skill.value, min: value }));
  };
  row.append(element('span', '', text('Field.rank')), skill, min);
  row.append(button(text('SetRank'), 'check', add, fail));
  return row;
}

/** Les effets rangés dans l'objet : lesquels l'usage pose, sur qui et quand. */
function effectForm(item: WritableItem): HTMLElement | null {
  const effects = [...(item.effects ?? [])];
  if (!effects.length) return null;
  const block = element('div', 'ces-effects');
  block.append(element('h4', '', text('Effects')));
  const { infuses } = actionFlag(item);
  for (const effect of effects) {
    const row = element('div', 'ces-row');
    row.dataset.effect = effect.id;
    const apply = applyOf(effect);
    const target = select(
      'target',
      [
        ['', text('NotApplied')],
        ['self', text('Target.self')],
        ['targets', text('Target.targets')],
      ],
      apply?.target ?? '',
    );
    const on = select(
      'on',
      // « Avec l'infusion » ne dit quelque chose que d'une action qui en pose une ; « à l'entrée », que si elle a une zone.
      (
        [
          'use',
          'hit',
          'graze',
          ...(infuses || apply?.on === 'infuse' ? (['infuse'] as const) : []),
          ...(infuses?.zone || apply?.on === 'enter' ? (['enter'] as const) : []),
        ] as const
      ).map((id): [string, string] => [id, text(`On.${id}`)]),
      apply?.on,
    );
    on.disabled = !target.value;
    const write = () => {
      const value = target.value as EffectApplication['target'] | '';
      setApply(
        effect,
        value ? { target: value, on: on.value as EffectApplication['on'] } : null,
      ).catch(fail);
    };
    target.addEventListener('change', write);
    on.addEventListener('change', write);
    const name = element('span', 'ces-name', effect.name);
    // Un effet transféré agit en permanence : le poser à l'usage le lui ôte.
    if (effect.transfer) name.append(element('em', '', ` ${text('Passive')}`));
    row.append(name, target, on);
    block.append(row);
  }
  return block;
}

/** Copier la règle d'un livre dont la bascule donne déjà ce bonus le doublerait. */
const doubles = (item: WritableItem, rule: Rule): boolean =>
  [...(item.effects ?? [])].some(
    (effect) => effect.transfer && duplicated(changesOf(effect), rule.applies) !== null,
  );

async function revert(item: WritableItem): Promise<void> {
  const confirmed = await (
    foundry.applications.api.DialogV2 as unknown as {
      confirm(config: object): Promise<boolean | null>;
    }
  ).confirm({
    window: { title: text('Revert') },
    content: `<p>${text('RevertHint')}</p>`,
    rejectClose: false,
  });
  if (confirmed) await removeWritten(item);
}

function controls(item: WritableItem, rule: Rule | null): HTMLElement[] {
  if (rule && rule.from !== 'item') {
    const hint = element('p', 'ces-hint', text('ReplaceHint'));
    const replace = button(text('Replace'), 'pen', () => copyRule(item, rule), fail);
    replace.classList.add('ces-replace');
    replace.append(element('span', '', ` ${text('Replace')}`));
    const extra = doubles(item, rule) ? [element('p', 'ces-hint', text('Doubles'))] : [];
    return [hint, ...extra, replace];
  }
  const found = [entryForm(item), rankForm(item), effectForm(item)].filter(
    (node): node is HTMLElement => !!node,
  );
  if (!rule) return found;
  const back = button(text('Revert'), 'rotate-left', () => revert(item), fail);
  back.classList.add('ces-revert');
  back.append(element('span', '', ` ${text('Revert')}`));
  return [...found, back];
}

/** Ajoute la section, ou la refait. */
export function addItemSection({ document: item, element: frame, isEditable }: ItemApplication) {
  const tab = frame.querySelector('.tab[data-tab="effects"]');
  if (!tab) return;
  tab.querySelector('.ces-item')?.remove();
  const rule = ruleOf(item);
  // Seul ce qui a une activation s'utilise ; le reste n'est montré que s'il a une règle.
  const usable = !!item.system.activation;
  if (!usable && !rule) return;

  const block = section('ces-item', text('Title'));
  const source = element('p', 'ces-source', text(`Source.${rule?.from ?? 'none'}`));
  source.dataset.source = rule?.from ?? 'none';
  block.append(source);
  // Un drapeau illisible est ignoré par le socle : le dire ici, où on peut le refaire.
  const broken = item.flags?.[MODULE_ID]?.action && rule?.from !== 'item';
  if (broken) block.append(element('p', 'ces-hint', text('Broken')));
  const editable = game.user!.isGM && isEditable;
  if (rule) block.append(ruleList(item, rule, editable));
  if (editable && (usable || rule?.from === 'item')) {
    block.append(...controls(item, broken ? null : rule));
  }
  // La règle héritée, pour situer le MJ qui l'a remplacée.
  if (rule?.from === 'item') {
    const behind = inheritedRule(item);
    if (behind) {
      block.append(
        element('p', 'ces-hint', text('Behind', { source: text(`Source.${behind.from}`) })),
      );
    }
  }
  tab.append(block);
}
