// De quoi bâtir les sections des fenêtres de Foundry. Aucun contrôle n'a de `name` : la fenêtre ne les enregistre pas avec
// ses champs à elle.
import { translate } from '../foundry/environment';

export const text = (key: string, data?: Record<string, string>) =>
  translate(`CES.Item.${key}`, data);

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  content = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

export function select(
  field: string,
  options: readonly (readonly [string, string])[],
  chosen = options[0]?.[0],
): HTMLSelectElement {
  const node = element('select');
  node.dataset.field = field;
  node.setAttribute('aria-label', text(`Field.${field}`));
  for (const [value, label] of options) {
    const option = element('option', '', label);
    option.value = value;
    node.append(option);
  }
  node.value = chosen ?? '';
  return node;
}

export function input(field: string, type: string): HTMLInputElement {
  const node = element('input');
  node.type = type;
  node.dataset.field = field;
  node.setAttribute('aria-label', text(`Field.${field}`));
  return node;
}

/** `task` en cours, le bouton ne répond plus : un double clic n'écrit pas deux fois. */
export function button(label: string, icon: string, task: () => Promise<unknown>, fail: Fail) {
  const node = element('button', 'ces-button');
  node.type = 'button';
  node.dataset.tooltip = label;
  node.setAttribute('aria-label', label);
  node.append(element('i', `fa-solid fa-${icon}`));
  node.addEventListener('click', (event) => {
    event.preventDefault();
    node.disabled = true;
    task()
      .catch(fail)
      .finally(() => (node.disabled = false));
  });
  return node;
}

export type Fail = (error: unknown) => void;

/** La section, sourde pour la fenêtre : ses changements de champs ne sont pas les siens. */
export function section(className: string, title: string): HTMLElement {
  const node = element('section', `ces-section ${className}`);
  node.addEventListener('change', (event) => event.stopPropagation());
  node.append(element('h3', '', title));
  return node;
}
