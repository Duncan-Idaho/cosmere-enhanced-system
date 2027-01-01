// La règle d'un objet et les changements d'un effet, en phrases : ce que la section de la fiche montre. Sans Foundry : la
// traduction et les noms sont passés par l'appelant. Aucun texte de l'objet n'est repris, que les noms d'effets écrits.
import type {
  ActionCost,
  ActionRule,
  Contributions,
  EffectContributions,
  EffectTemplate,
  RuleOffer,
  StatusId,
} from '../api/types';
import type { SaidDuration } from '../foundry/describe';
import { CONTRIBUTION_NAMES, type ContributionName } from '../states/contributions';
import { isValued } from '../states/values';

export interface Words {
  t(key: string, data?: Record<string, string>): string;
  status(id: StatusId): string;
  skill(id: string): string;
  attribute(id: string): string;
  damage(id: string): string;
  duration(duration: SaidDuration): string;
}

const list = (values: readonly string[]) => values.join(', ');
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

function rollLine(words: Words, data: EffectContributions['rolls']): string {
  const { kind, value, die, perLevel, skills, attributes, attack, items, reach, anyTarget, text } =
    data;
  const parts = [words.t(`CES.Item.Kind.${kind}`)];
  if (value !== undefined) parts[0] += ` ${value}`;
  if (perLevel) parts.push(words.t('CES.Item.Scope.PerLevel'));
  if (die && die !== 'd20') parts.push(words.t(`CES.Item.Die.${die}`));
  if (skills) parts.push(list(skills.map((id) => words.skill(id))));
  if (attributes) parts.push(list(attributes.map((id) => words.attribute(id))));
  if (attack) parts.push(words.t(`CES.Item.Attack.${attack === true ? 'any' : attack}`));
  if (items) parts.push(words.t('CES.Item.Scope.Items', { items: list(items) }));
  if (reach) parts.push(words.t('CES.Item.Scope.Reach'));
  if (anyTarget) parts.push(words.t('CES.Item.Scope.AnyTarget'));
  if (text) parts.push(words.t(text));
  return parts.join(' · ');
}

const LINES: { [N in ContributionName]: (words: Words, data: EffectContributions[N]) => string } = {
  rolls: rollLine,
  grants: rollLine,
  costs(words, { resource, delta, items, last }) {
    const parts = [`${words.t(`CES.Item.Resource.${resource}`)} ${signed(delta)}`];
    if (items) parts.push(words.t('CES.Item.Scope.Items', { items: list(items) }));
    if (last) parts.push(words.t('CES.Item.Scope.Last'));
    return parts.join(' · ');
  },
  speed(words, { kind, modes }) {
    const parts = [words.t(`CES.Speed.${kind}`)];
    if (modes) parts.push(list(modes.map((mode) => words.t(`CES.Item.Mode.${mode}`))));
    return parts.join(' · ');
  },
  actions(words, { actionsLost, reactionsLost, fastTurn, only }) {
    const parts: string[] = [];
    if (actionsLost) parts.push(words.t('CES.Actions.Lost', { count: String(actionsLost) }));
    if (reactionsLost) {
      parts.push(words.t('CES.Actions.ReactionsLost', { count: String(reactionsLost) }));
    }
    if (fastTurn === false) parts.push(words.t('CES.Actions.NoFastTurn'));
    if (only) parts.push(words.t('CES.Actions.Only'));
    return parts.join(' · ');
  },
  healing: (_words, { formula }) => formula,
};

export function contributionLine<N extends ContributionName>(
  words: Words,
  name: N,
  data: EffectContributions[N],
): string {
  return words.t('CES.Source.Explained', {
    source: words.t(`CES.Item.Change.${name}`),
    text: LINES[name](words, data),
  });
}

export const contributionLines = (words: Words, contributions: Contributions): string[] =>
  CONTRIBUTION_NAMES.flatMap((name) =>
    (contributions[name] ?? []).map((data) => contributionLine(words, name, data as never)),
  );

function valueText(words: Words, { status, value, partialValue }: EffectTemplate): string {
  if (!status || !isValued(status)) return '';
  const given = { ...partialValue, ...value } as Record<string, string | number | undefined>;
  if (status === 'afflicted') {
    const type = given.damageType ? words.damage(String(given.damageType)) : '';
    return [given.formula, type].filter(Boolean).join(' ');
  }
  if (status === 'depleted') return String(given.power ?? '');
  if (!given.attribute) return '';
  return `${words.attribute(String(given.attribute))} ${status === 'enhanced' ? '+' : '−'}${given.amount}`;
}

/** « Slowed · sur les cibles · à la touche · Fin : … ». */
export function applyLine(words: Words, effect: EffectTemplate): string {
  const { status, name, target, on, turnOf, duration, changes } = effect;
  const what = status ? words.status(status) : (name ?? '');
  const value = valueText(words, effect);
  const parts = [
    value ? `${what} [${value}]` : what,
    words.t(`CES.Item.Target.${target}`),
    words.t(`CES.Item.On.${on}`),
  ];
  if (duration && (duration.value != null || duration.expiry)) {
    const { value: count = null, units = 'seconds', expiry = null } = duration;
    const said =
      count !== null && typeof count === 'object'
        ? words.t('CES.Item.Ranks', { skill: words.skill(count.ranks) })
        : count;
    parts.push(words.duration({ value: said, units, expiry }));
    if (turnOf === 'origin') parts.push(words.t('CES.Item.TurnOfOrigin'));
  }
  if (effect.test) parts.push(words.t('CES.Item.OnFailedTest'));
  if (effect.talent) parts.push(words.t('CES.Item.WithTalent'));
  if (effect.withoutTalent) parts.push(words.t('CES.Item.WithoutTalent'));
  if (changes) parts.push(...contributionLines(words, changes));
  return parts.join(' · ');
}

function offerLine(words: Words, { talent }: RuleOffer): string {
  return words.t(talent ? 'CES.Item.Offer.LifeReturnTalent' : 'CES.Item.Offer.LifeReturn');
}

function movementLine(words: Words, movement: NonNullable<ActionRule['movement']>): string {
  const { distance, mode, ask } = movement;
  const parts = [
    'feet' in distance
      ? words.t('CES.Item.Movement.Feet', { feet: String(distance.feet) })
      : words.t('CES.Item.Movement.Rate', { rate: String(distance.rate) }),
  ];
  if (mode) parts.push(words.t(`CES.Item.Mode.${mode}`));
  if (ask) parts.push(words.t('CES.Item.Movement.Ask'));
  return words.t('CES.Source.Explained', {
    source: words.t('CES.Item.Movement.Title'),
    text: parts.join(' · '),
  });
}

/** Tout ce qu'une règle dit hors des conditions exigées et retirées, qui ont leurs listes. */
export function otherLines(words: Words, rule: ActionRule): string[] {
  const {
    allowedWhile,
    offers,
    movement,
    infuses,
    recovers,
    infusionReach,
    infusionUpkeep,
    cost,
    maintain,
  } = rule;
  const lines: string[] = [];
  if (allowedWhile?.length) {
    const statuses = list(allowedWhile.map((id) => words.status(id)));
    lines.push(words.t('CES.Item.AllowedWhile', { statuses }));
  }
  for (const offer of offers ?? []) lines.push(offerLine(words, offer));
  if (movement) lines.push(movementLine(words, movement));
  if (infuses) {
    const targets = list(
      infuses.into.map((target) => words.t(`CES.Item.InfusionTarget.${target}`)),
    );
    lines.push(words.t('CES.Item.Infuses', { targets }));
  }
  if (recovers) lines.push(words.t('CES.Item.Recovers'));
  if (infusionReach) {
    const { surges } = infusionReach;
    const [key, feet] =
      'feet' in infusionReach ? ['Reach', infusionReach.feet] : ['Bond', infusionReach.bond];
    const line = words.t(`CES.Item.Infusion${key}`, { feet: String(feet) });
    lines.push(surges ? `${line} (${list(surges.map((id) => words.skill(id)))})` : line);
  }
  if (infusionUpkeep) {
    const { surges, into, every, free } = infusionUpkeep;
    const parts = [list(surges.map((id) => words.skill(id)))];
    if (into) parts.push(list(into.map((id) => words.t(`CES.Item.InfusionTarget.${id}`))));
    if (every !== undefined) {
      const rounds = typeof every === 'number' ? String(every) : words.skill(every.ranks);
      parts.push(words.t('CES.Item.InfusionEvery', { rounds }));
    }
    if (free) parts.push(words.t(`CES.Item.InfusionFree.${free}`));
    lines.push(words.t('CES.Item.InfusionUpkeep', { text: parts.join(' · ') }));
  }
  const price = ({ type, value }: ActionCost) =>
    `${words.t(`CES.Item.CostType.${type}`)}${value === undefined ? '' : ` ${value}`}`;
  if (cost) lines.push(words.t('CES.Item.Cost', { cost: price(cost) }));
  if (maintain) {
    lines.push(
      maintain.cost
        ? words.t('CES.Item.MaintainCost', { cost: price(maintain.cost) })
        : words.t('CES.Item.Maintain'),
    );
  }
  return lines;
}
