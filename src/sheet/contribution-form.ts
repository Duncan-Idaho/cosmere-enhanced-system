// Ce que la fenêtre d'effet fait saisir d'un changement : des champs en texte, rendus en une donnée valide ou `null`.
import {
  contributionChanges,
  type ContributionName,
  readContributions,
} from '../states/contributions';

export type Fields = Record<string, string>;

const number = (text: string | undefined) => (text?.trim() ? Number(text) : undefined);
const flag = (text: string | undefined) => (text === 'true' ? true : undefined);
const single = (text: string | undefined) => (text ? [text] : undefined);
const clean = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

const NUMERIC = ['bonus', 'penalty', 'opportunity', 'complication'];

function roll(given: Fields) {
  const { kind, die, attack, text } = given;
  return clean({
    kind,
    value: NUMERIC.includes(kind ?? '') ? number(given.value) : undefined,
    perLevel: flag(given.perLevel),
    die: die && die !== 'd20' ? die : undefined,
    skills: single(given.skill),
    attributes: single(given.attribute),
    attack: attack === 'any' ? true : attack || undefined,
    reach: flag(given.reach),
    anyTarget: flag(given.anyTarget),
    text: text?.trim() || undefined,
  });
}

const BUILD: Record<ContributionName, (given: Fields) => Record<string, unknown>> = {
  rolls: roll,
  grants: roll,
  costs: (given) =>
    clean({ resource: given.resource, delta: number(given.delta), last: flag(given.last) }),
  speed: (given) => clean({ kind: given.speed, modes: single(given.mode) }),
  actions: (given) =>
    clean({
      actionsLost: number(given.actionsLost),
      reactionsLost: number(given.reactionsLost),
      fastTurn: given.noFastTurn === 'true' ? false : undefined,
    }),
  healing: (given) => clean({ formula: given.formula?.trim() || undefined }),
};

/** La donnée d'un changement, ou `null` si ce qui est saisi n'en fait pas une que le socle lit. */
export function contributionOf(name: ContributionName, given: Fields): object | null {
  const data = BUILD[name](given);
  let valid = true;
  const [change] = contributionChanges({ [name]: [data] }, 14);
  const read = readContributions([change!], () => (valid = false));
  return valid && read[name] ? data : null;
}
