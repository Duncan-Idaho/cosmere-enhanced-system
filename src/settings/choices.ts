// Les réglages à choix d'une règle : ce qu'un mode « manuel ou auto » ne sait pas dire. La fenêtre « Automatisation »
// les montre sous leur règle. Une ligne par réglage ; textes sous `CES.Choices.<clé>` (`Name`, `Hint`, `Options`).
import type { RuleId } from '../api/types';
import { MODULE_ID } from '../constants';
import { STANCE_ON_USE } from '../rules/stance-use';

interface Choice {
  key: string;
  rule: RuleId;
  options: readonly string[];
  default: string;
}

export const CHOICES = [
  /** À la fin de quel tour d'un boss Afflicted fait ses dégâts. */
  {
    key: 'afflictedBossTurns',
    rule: 'afflicted.turnEnd',
    options: ['fast', 'slow', 'both'],
    default: 'slow',
  },
  /** Quel repos finit Empowered. */
  {
    key: 'empoweredRest',
    rule: 'empowered.rest',
    options: ['rest', 'long'],
    default: 'rest',
  },
  /** Surprised d'une blessure : tant qu'elle dure, ou au début de chaque rencontre. */
  {
    key: 'injurySurprised',
    rule: 'injury.state',
    options: ['injury', 'combat'],
    default: 'injury',
  },
  /** La prise de posture par l'action d'un talent : suivre la règle, ou un choix contraire repris de l'ancien réglage. */
  { key: 'stanceOnUse', rule: 'action.use', options: STANCE_ON_USE, default: 'rule' },
  /** Les états du catalogue et de la liste intégrée : suivre la règle, ou seulement les annoncer. */
  { key: 'catalogApply', rule: 'action.use', options: ['rule', 'announce'], default: 'rule' },
  /** Le repli du catalogue : chercher dans le texte d'une action les états qu'elle pose. */
  { key: 'catalogText', rule: 'action.use', options: ['off', 'on'], default: 'off' },
] as const satisfies readonly Choice[];

/** Des réglages à choix que la fenêtre ne montre pas : ce que le MJ a déjà répondu. */
const HIDDEN = [
  { key: 'actionsOffered', options: ['no', 'yes'], default: 'no' },
  /** Les « Réinfuser » ajoutées sans marque, avant la 1.24.0 : triées une fois. */
  { key: 'reinfuseSorted', options: ['no', 'yes'], default: 'no' },
] as const;

const ALL = [...CHOICES, ...HIDDEN];

export type ChoiceKey = (typeof ALL)[number]['key'];
export type ChoiceValue<K extends ChoiceKey> = Extract<
  (typeof ALL)[number],
  { key: K }
>['options'][number];

/** Les réglages de Foundry, pour des clés que ses types ne connaissent pas. */
const settings = () =>
  game.settings as unknown as {
    register(module: string, key: string, data: object): void;
    get(module: string, key: string): unknown;
    set(module: string, key: string, value: unknown): Promise<unknown>;
  };

const find = (key: ChoiceKey) => ALL.find((choice) => choice.key === key)!;

export function registerChoices(): void {
  for (const choice of ALL) {
    settings().register(MODULE_ID, choice.key, {
      scope: 'world',
      config: false,
      type: String,
      default: choice.default,
    });
  }
}

/** La valeur d'un réglage à choix ; son défaut si la valeur enregistrée n'est pas un de ses choix. */
export function choice<K extends ChoiceKey>(key: K): ChoiceValue<K> {
  const { options, default: fallback } = find(key);
  const value = settings().get(MODULE_ID, key);
  return ((options as readonly unknown[]).includes(value) ? value : fallback) as ChoiceValue<K>;
}

export const setChoice = <K extends ChoiceKey>(key: K, value: ChoiceValue<K>) =>
  settings().set(MODULE_ID, key, value);

export const isChoice = (key: ChoiceKey, value: unknown): boolean =>
  (find(key).options as readonly unknown[]).includes(value);
