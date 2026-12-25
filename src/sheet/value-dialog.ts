// La fenêtre d'un état posé à la main : sa valeur s'il en a une, sa fin en Foundry 14 et, quand le personnage porte déjà un
// état à valeur, ses effets à retirer. Fermée ou annulée, rien ne change.
import type { StateValues, StatusId } from '../api/types';
import { translate, vocabulary } from '../foundry/environment';
import { isValued, type ValuedStatusId } from '../states/values';
import { endsFor } from './end-choice';

/** Ce qui est saisi, tel quel : la fenêtre revient avec quand la valeur n'est pas valide. */
export type Input = Record<string, string>;

export type Answer = { action: 'add'; input: Input } | { action: 'remove'; effects: string[] };

export interface Existing {
  uuid: string;
  name: string;
}

/** Ce que la fenêtre sait des tours, pour proposer une fin. */
export interface EndContext {
  /** Le combattant dont c'est le tour. */
  running: string | null;
  /** Les combattants à proposer, celui du personnage compris ; vide hors rencontre. */
  combatants: { id: string; name: string }[];
  /** Celui proposé d'abord. */
  chosen: string | null;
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

function endFields({ running, combatants, chosen }: EndContext, input: Input): HTMLElement[] {
  const ends = endsFor(combatants.length > 0, running);
  const name = combatants.find(({ id }) => id === running)?.name ?? '';
  const labels = Object.fromEntries(
    ends.map(({ id }) => [id, translate(`CES.Sheet.End.${id}`, { name })]),
  );
  const end = field('End', select('end', labels, input.end ?? 'none'));
  if (!combatants.length) return [end];
  const names = Object.fromEntries(combatants.map((combatant) => [combatant.id, combatant.name]));
  return [end, field('TurnOf', select('turnOf', names, input.turnOf ?? chosen ?? undefined))];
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

/** `end` : `null` pour ne pas demander de fin. */
export async function askState(
  title: string,
  status: StatusId,
  existing: readonly Existing[],
  input: Input,
  end: EndContext | null,
): Promise<Answer | null> {
  const content = document.createElement('div');
  content.className = 'ces-state-value';
  if (existing.length) content.append(existingList(existing));
  if (isValued(status)) content.append(...fields(status, input));
  if (end) content.append(...endFields(end, input));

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
