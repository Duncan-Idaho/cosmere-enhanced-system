// Dans la fenêtre d'effet de Foundry, onglet des changements : ce que l'effet change pour le socle, en clair, et de quoi
// l'écrire sans JSON. Ce qui était saisi dans la fenêtre est enregistré avec le changement ajouté ou retiré.
import { generation, logError, vocabulary } from '../foundry/environment';
import { changesOf, statusesOf } from '../foundry/read';
import type { EffectDocument } from '../foundry/types';
import { MODULE_ID } from '../constants';
import {
  addChange,
  CONTRIBUTION_NAMES,
  contributionName,
  type ContributionName,
  type EffectChange,
  readContributions,
} from '../states/contributions';
import { contributionOf, type Fields } from './contribution-form';
import { button, element, input, section, select, text } from './dom';
import { contributionLines } from './rule-lines';
import { skillOptions, words } from './words';

export interface EffectApplicationWindow {
  document: EffectDocument;
  element: HTMLElement;
  isEditable: boolean;
  form: HTMLFormElement;
  _prepareSubmitData(event: null, form: HTMLFormElement, formData: unknown): object;
  _processSubmitData(
    event: Event | null,
    form: HTMLFormElement,
    data: object,
    options?: object,
  ): Promise<unknown>;
  tabGroups: Record<string, string | null>;
  changeTab(tab: string, group: string): void;
}

export const fail = (error: unknown) => {
  ui.notifications!.warn(text('Failed'));
  logError('sheet, effect section', error);
};

const path = () => (generation() >= 14 ? 'system.changes' : 'changes');

const same = (a: EffectChange, b: EffectChange) =>
  a.key === b.key && String(a.value) === String(b.value);

/** Ce qui est saisi dans la fenêtre, tel qu'elle l'enregistrerait. */
export function entered(app: EffectApplicationWindow): object {
  const { FormDataExtended } = foundry.applications.ux as unknown as {
    FormDataExtended: new (form: HTMLFormElement) => unknown;
  };
  return app._prepareSubmitData(null, app.form, new FormDataExtended(app.form));
}

/** Enregistre la fenêtre telle que saisie, avec ses changements retouchés. */
async function write(
  app: EffectApplicationWindow,
  change: (changes: EffectChange[]) => EffectChange[],
): Promise<void> {
  const data = entered(app);
  const given = foundry.utils.getProperty(data, path()) as object | undefined;
  const changes = given ? (Object.values(given) as EffectChange[]) : changesOf(app.document);
  foundry.utils.setProperty(data, path(), change(changes));
  await app._processSubmitData(null, app.form, data);
}

type Control = HTMLSelectElement | HTMLInputElement;

const pairs = (ids: readonly string[], key: string): [string, string][] =>
  ids.map((id) => [id, text(`${key}.${id}`)]);

const optional = (options: [string, string][]): [string, string][] => [['', '—'], ...options];

const checkbox = (field: string) => {
  const node = input(field, 'checkbox');
  const label = element('label', 'ces-check');
  label.append(node, ` ${text(`Field.${field}`)}`);
  return label;
};

const NUMERIC = ['bonus', 'penalty', 'opportunity', 'complication'];

/** Le champ avec son nom écrit : une liste vide ne dirait rien d'elle-même. */
function labelled(control: Control): HTMLElement {
  const label = element('label', 'ces-field');
  label.append(element('span', '', text(`Field.${control.dataset.field}`)), control);
  return label;
}

/** Les champs de chaque sorte de changement. */
function fieldsOf(name: ContributionName, attributes: [string, string][]): HTMLElement[] {
  if (name === 'rolls' || name === 'grants') {
    const value = input('value', 'number');
    value.value = '1';
    const kind = select(
      'kind',
      pairs(
        ['advantage', 'disadvantage', 'bonus', 'penalty', 'opportunity', 'complication', 'note'],
        'Kind',
      ),
    );
    const amount = labelled(value);
    // Seuls les montants et les seuils se comptent.
    const show = () => (amount.hidden = !NUMERIC.includes(kind.value));
    kind.addEventListener('change', show);
    show();
    return [
      labelled(kind),
      amount,
      labelled(select('die', pairs(['d20', 'plot', 'damage'], 'Die'))),
      labelled(select('skill', optional(skillOptions()))),
      labelled(select('attribute', optional(attributes))),
      labelled(select('attack', optional(pairs(['any', 'melee', 'ranged'], 'Attack')))),
      labelled(input('text', 'text')),
      checkbox('perLevel'),
      ...(name === 'grants' ? [checkbox('reach'), checkbox('anyTarget')] : []),
    ];
  }
  if (name === 'costs') {
    const delta = input('delta', 'number');
    delta.value = '-1';
    const resource = select('resource', pairs(['foc', 'inv', 'act'], 'Resource'));
    return [labelled(resource), labelled(delta), checkbox('last')];
  }
  if (name === 'speed') {
    return [
      labelled(select('speed', pairs(['half', 'fixedOnly', 'none'], 'SpeedKind'))),
      labelled(select('mode', optional(pairs(['walk', 'swim', 'fly'], 'Mode')))),
    ];
  }
  if (name === 'healing') return [labelled(input('formula', 'text'))];
  return [
    labelled(input('actionsLost', 'number')),
    labelled(input('reactionsLost', 'number')),
    checkbox('noFastTurn'),
  ];
}

const read = (fields: HTMLElement): Fields =>
  Object.fromEntries(
    [...fields.querySelectorAll<Control>('[data-field]')].map((control) => [
      control.dataset.field!,
      control instanceof HTMLInputElement && control.type === 'checkbox'
        ? String(control.checked)
        : control.value,
    ]),
  );

function addForm(app: EffectApplicationWindow): HTMLElement[] {
  const attributes = Object.entries(vocabulary().attributes);
  const kind = select('change', pairs(CONTRIBUTION_NAMES, 'Change'));
  const fields = element('div', 'ces-fields');
  const show = () =>
    fields.replaceChildren(...fieldsOf(kind.value as ContributionName, attributes));
  kind.addEventListener('change', show);
  show();
  const add = async () => {
    const name = kind.value as ContributionName;
    const data = contributionOf(name, read(fields));
    if (!data) {
      ui.notifications!.warn(text('Invalid'));
      return;
    }
    const change = addChange(generation(), `flags.${MODULE_ID}.${name}`, data);
    await write(app, (changes) => [...changes, change]);
  };
  const submit = button(text('AddChange'), 'plus', add, fail);
  submit.classList.add('ces-add-change');
  submit.append(element('span', '', ` ${text('AddChange')}`));
  return [labelled(kind), fields, submit];
}

/** Ajoute la section, ou la refait. */
export function addEffectSection(app: EffectApplicationWindow): void {
  const tab = app.element.querySelector('.tab[data-tab="changes"]');
  if (!tab) return;
  tab.querySelector('.ces-effect')?.remove();
  const effect = app.document;
  const editable = game.user!.isGM && app.isEditable;
  const speech = words();
  const own = changesOf(effect).filter((change) => contributionName(change.key ?? ''));
  const statuses = statusesOf(effect);
  if (!editable && !own.length) return;

  const block = section('ces-effect', text('Title'));
  const list = element('ul', 'ces-rule');
  for (const change of own) {
    const lines = contributionLines(speech, readContributions([change]));
    const item = element('li', 'ces-line');
    item.append(element('span', '', lines.join(' ; ') || text('Unreadable')));
    if (editable) {
      const remove = () =>
        write(app, (changes) => {
          const found = changes.findIndex((other) => same(other, change));
          return changes.filter((_, index) => index !== found);
        });
      item.append(button(text('RemoveEntry'), 'xmark', remove, fail));
    }
    list.append(item);
  }
  block.append(list);
  // Sans le numéro de définition, la condition ajoute ses changements courants à ceux-ci.
  if (statuses.length && effect.flags[MODULE_ID]?.definition === undefined) {
    const names = statuses.map((id) => speech.status(id)).join(', ');
    block.append(element('p', 'ces-hint', text('AlsoStatus', { statuses: names })));
  }
  if (editable) block.append(...addForm(app));
  tab.append(block);
}
