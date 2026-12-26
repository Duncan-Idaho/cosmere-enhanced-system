// La fenêtre d'un état à valeur posé à la main : sa valeur et, quand le personnage le porte déjà, ses effets à retirer.
// Fermée ou annulée, rien ne change.
import type { StateValues } from '../api/types';
import { translate, vocabulary } from '../foundry/environment';
import type { ValuedStatusId } from '../states/values';

/** Ce qui est saisi, tel quel : la fenêtre revient avec quand la valeur n'est pas valide. */
export type Input = Record<string, string>;

export type Answer = { action: 'add'; input: Input } | { action: 'remove'; effects: string[] };

export interface Existing {
  uuid: string;
  name: string;
}

interface Dialog {
  wait(config: object): Promise<Answer | 'cancel' | null | undefined>;
}

const text = (key: string) => translate(`CES.Sheet.Value.${key}`);

/** La valeur au format de l'API ; `buildValue` dit ensuite si elle est valide. */
export function valueOf(status: ValuedStatusId, input: Input): StateValues[ValuedStatusId] {
  if (status === 'afflicted') {
    return { formula: input.formula ?? '', damageType: input.damageType ?? '' };
  }
  if (status === 'depleted') return { power: input.power ?? '' };
  return { attribute: input.attribute ?? '', amount: Number(input.amount) };
}

function field(label: string, control: HTMLElement): HTMLElement {
  const group = document.createElement('div');
  group.className = 'form-group';
  const title = document.createElement('label');
  title.textContent = text(label);
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  fields.append(control);
  group.append(title, fields);
  return group;
}

// Les valeurs sont des attributs : la fenêtre reçoit le HTML, pas les éléments.
function textInput(name: string, value: string): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'text';
  input.name = name;
  input.setAttribute('value', value);
  return input;
}

function amountInput(value: string): HTMLInputElement {
  const input = textInput('amount', value);
  input.type = 'number';
  input.min = '1';
  input.step = '1';
  return input;
}

function select(name: string, options: Record<string, string>, chosen?: string) {
  const element = document.createElement('select');
  element.name = name;
  for (const [id, label] of Object.entries(options)) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    option.toggleAttribute('selected', id === chosen);
    element.append(option);
  }
  return element;
}

function fields(status: ValuedStatusId, input: Input): HTMLElement[] {
  const { attributes, damageTypes } = vocabulary();
  if (status === 'afflicted') {
    // Le soin est un « type de dégâts » du système.
    const types = Object.fromEntries(Object.entries(damageTypes).filter(([id]) => id !== 'heal'));
    return [
      field('Damage', textInput('formula', input.formula ?? '1d4')),
      field('DamageType', select('damageType', types, input.damageType ?? 'vital')),
    ];
  }
  if (status === 'depleted') return [field('Power', textInput('power', input.power ?? ''))];
  return [
    field('Amount', amountInput(input.amount ?? '1')),
    field('Attribute', select('attribute', attributes, input.attribute)),
  ];
}

function existingList(existing: readonly Existing[]): HTMLElement {
  const list = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = text('Current');
  list.append(legend);
  for (const { uuid, name } of existing) {
    const label = document.createElement('label');
    label.className = 'checkbox';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = uuid;
    // Un seul effet : le retirer ne demande que le bouton.
    box.toggleAttribute('checked', existing.length === 1);
    label.append(box, ` ${name}`);
    list.append(label);
  }
  return list;
}

const readInput = (form: HTMLFormElement): Input =>
  Object.fromEntries(
    [
      ...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input[name]:not([type="checkbox"]), select[name]',
      ),
    ].map(({ name, value }) => [name, value]),
  );

const checked = (form: HTMLFormElement): string[] =>
  [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')].map(
    ({ value }) => value,
  );

export async function askValue(
  title: string,
  status: ValuedStatusId,
  existing: readonly Existing[],
  input: Input,
): Promise<Answer | null> {
  const content = document.createElement('div');
  content.className = 'ces-state-value';
  if (existing.length) content.append(existingList(existing));
  content.append(...fields(status, input));

  type Button = { form: HTMLFormElement };
  const add = {
    action: 'add',
    label: text('Add'),
    default: true,
    callback: (_: Event, { form }: Button) => ({ action: 'add', input: readInput(form) }),
  };
  const remove = {
    action: 'remove',
    label: text('Remove'),
    callback: (_: Event, { form }: Button) => ({ action: 'remove', effects: checked(form) }),
  };
  const cancel = { action: 'cancel', label: text('Cancel'), callback: () => 'cancel' };

  const answer = await (foundry.applications.api.DialogV2 as unknown as Dialog).wait({
    window: { title },
    position: { width: 400 },
    content: content.outerHTML,
    buttons: [add, ...(existing.length ? [remove] : []), cancel],
    rejectClose: false,
  });
  return answer && answer !== 'cancel' ? answer : null;
}
