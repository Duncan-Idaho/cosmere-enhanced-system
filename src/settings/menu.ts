// La fenêtre « Automatisation » des réglages : le choix général règle toutes les règles, puis chacune se change.
import type { RuleId, RuleMode } from '../api/types';
import { MODULE_ID } from '../constants';
import { ruleMode, setting } from '../rules/automation';
import { RULE_IDS } from '../rules/ids';
import { type ChoiceKey, CHOICES, choice, setChoice } from './choices';
import { automation, setAutomation } from './settings';

const MODES: readonly RuleMode[] = ['manual', 'auto'];
const GENERAL = 'general';

const localize = (key: string) => game.i18n!.localize(`CES.${key}`);

/** Une ligne : un libellé, une liste de choix (valeur et texte), une aide. */
function row(
  name: string,
  label: string,
  hint: string,
  value: string,
  options: readonly (readonly [string, string])[] = MODES.map(
    (mode) => [mode, localize(`Automation.${mode}`)] as const,
  ),
): HTMLElement {
  const group = document.createElement('div');
  group.className = 'form-group';
  const title = document.createElement('label');
  title.textContent = label;
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  const select = document.createElement('select');
  select.name = name;
  for (const [option, text] of options) {
    select.add(new Option(text, option, false, option === value));
  }
  fields.append(select);
  const help = document.createElement('p');
  help.className = 'hint';
  help.textContent = hint;
  group.append(title, fields, help);
  return group;
}

function content(): HTMLElement {
  const value = automation();
  const body = document.createElement('div');
  body.className = 'standard-form scrollable';
  body.style.maxHeight = '70vh';
  body.append(
    row(GENERAL, localize('Automation.General'), localize('Automation.GeneralHint'), value.default),
    document.createElement('hr'),
    ...RULE_IDS.flatMap((id) => [
      row(id, localize(`Rules.${id}.Name`), localize(`Rules.${id}.Hint`), ruleMode(value, id)),
      ...CHOICES.filter(({ rule }) => rule === id).map(({ key, options }) =>
        row(
          key,
          localize(`Choices.${key}.Name`),
          localize(`Choices.${key}.Hint`),
          choice(key),
          options.map((option) => [option, localize(`Choices.${key}.Options.${option}`)] as const),
        ),
      ),
    ]),
  );
  const footer = document.createElement('footer');
  footer.className = 'form-footer';
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = localize('Automation.Save');
  footer.append(save);
  const root = document.createElement('div');
  root.className = 'standard-form';
  root.append(body, footer);
  return root;
}

const select = (form: HTMLElement, name: string) =>
  form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;

async function save(_event: Event, form: HTMLFormElement): Promise<void> {
  const modes: Partial<Record<RuleId, RuleMode>> = {};
  for (const id of RULE_IDS) modes[id] = select(form, id).value as RuleMode;
  await setAutomation(setting(select(form, GENERAL).value as RuleMode, modes));
  for (const { key } of CHOICES) {
    const value = select(form, key).value as ReturnType<typeof choice<ChoiceKey>>;
    if (value !== choice(key)) await setChoice(key, value);
  }
}

/** La classe n'est faite qu'à l'`init` : `foundry` n'existe pas avant. */
export function registerMenu(): void {
  const { ApplicationV2 } = foundry.applications.api;

  class AutomationMenu extends ApplicationV2 {
    static override DEFAULT_OPTIONS = {
      id: `${MODULE_ID}-automation`,
      tag: 'form',
      window: { title: 'CES.Automation.Title', icon: 'fa-solid fa-gears' },
      position: { width: 560 },
      form: { handler: save, closeOnSubmit: true },
    };

    override async _renderHTML(): Promise<HTMLElement> {
      return content();
    }

    override _replaceHTML(result: HTMLElement, element: HTMLElement): void {
      element.replaceChildren(result);
      select(element, GENERAL).addEventListener('change', (event) => {
        const mode = (event.target as HTMLSelectElement).value;
        for (const id of RULE_IDS) select(element, id).value = mode;
      });
    }
  }

  game.settings!.registerMenu(MODULE_ID, 'automation', {
    name: 'CES.Automation.Title',
    label: 'CES.Automation.Open',
    hint: 'CES.Automation.Hint',
    icon: 'fa-solid fa-gears',
    type: AutomationMenu as never,
    restricted: true,
  });
}
