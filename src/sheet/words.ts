// Les noms que les phrases des sections prennent à Foundry et au système.
import type { StatusId } from '../api/types';
import { describeDuration } from '../foundry/describe';
import { config, translate, vocabulary } from '../foundry/environment';
import { NO_START } from '../foundry/read';
import { isStatusId, STATUS_IDS } from '../states/definitions';
import type { Words } from './rule-lines';

const statusName = (id: StatusId) => {
  const found = [...config().statusEffects].find((status) => status.id === id);
  return found ? translate(found.name) : id;
};

export const statusOptions = (): [string, string][] =>
  STATUS_IDS.filter(isStatusId)
    .map((id): [string, string] => [id, statusName(id)])
    .sort(([, a], [, b]) => a.localeCompare(b));

interface Skill {
  label: string;
  /** Faux : une surge, ou une compétence ajoutée par un module. */
  core?: boolean;
}
const skills = () =>
  (CONFIG as unknown as { COSMERE: { skills: Record<string, Skill> } }).COSMERE.skills;

export const skillOptions = (): [string, string][] =>
  Object.entries(skills())
    .map(([id, { label }]): [string, string] => [id, translate(label)])
    .sort(([, a], [, b]) => a.localeCompare(b));

/** Les compétences, les surges d'abord : sans livre, le système n'en a aucune. */
export function surgeOptions(): [string, string][] {
  const known = skills();
  const rank = ([id]: [string, string]) => (known[id]?.core ? 1 : 0);
  return skillOptions().sort((a, b) => rank(a) - rank(b));
}

export function words(): Words {
  const names = Object.fromEntries(skillOptions());
  const { attributes, damageTypes } = vocabulary();
  return {
    t: translate,
    status: statusName,
    skill: (id) => names[id] ?? id,
    attribute: (id) => attributes[id] ?? id,
    damage: (id) => damageTypes[id] ?? id,
    duration: (duration) => describeDuration(duration, NO_START),
  };
}
