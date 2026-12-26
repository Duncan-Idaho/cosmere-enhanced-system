// Ce qui s'applique à un jet précis (docs/api.md, § 4) : fonction pure. Filtrer par portée de chaque entrée, joindre ce
// que les cibles donnent, combiner avantages et désavantages, et dire ce que chaque entrée est devenue.
import type { ModifierOutcome, ResolvedRoll, RollModifier } from '../api/types';
import { BASE_OPPORTUNITY, STANCE_MODALITY } from '../stances/definitions';

/** Le jet tel que les règles le voient. */
export interface RollSubject {
  skill: string | null;
  attribute: string | null;
  /** `null` : pas une attaque ; `unknown` : attaque dont on ignore si elle est de mêlée. */
  attack: 'melee' | 'ranged' | 'unknown' | null;
  item: string | null;
  /** Le seuil d'opportunité propre à l'action, s'il y en a un. */
  opportunity: number | null;
  /** Une attaque sans type dont le texte parle de portée sans dire d'allonge : à montrer, pas à appliquer. */
  doubtful?: boolean;
}

export interface Target {
  uuid: string;
  /** Ce que la cible donne à qui l'attaque. */
  grants: RollModifier[];
  /** Un jeton caché ne donne rien que les joueurs puissent lire. */
  hidden: boolean;
  /** Le lanceur est-il à portée de mêlée de cette cible ? `null` : on ne sait pas (cible sans jeton). */
  inReach: boolean | null;
}

function matches(entry: RollModifier, subject: RollSubject): boolean {
  const { skills, attributes, attack, items } = entry;
  if (skills && !(subject.skill && skills.includes(subject.skill))) return false;
  if (attributes && !(subject.attribute && attributes.includes(subject.attribute))) return false;
  if (items && !(subject.item && items.includes(subject.item))) return false;
  if (attack === undefined) return true;
  if (!subject.attack) return false;
  return attack === true || subject.attack === attack || subject.attack === 'unknown';
}

type Resolved = ResolvedRoll['modifiers'][number];

/** Deux cibles qui donnent la même chose : une seule entrée dans le résultat. */
const key = ({ kind, value, die, source }: RollModifier) =>
  JSON.stringify([source.status ?? source.label, kind, value, die]);

interface Group {
  entries: Resolved[];
  /** Compte dans le résultat net. */
  counted: boolean;
  outcome: ModifierOutcome | null;
  /** Donnée par une partie seulement des cibles : c'est ce qui est dit d'elle, qu'elle compte ou non. */
  partial?: boolean;
}

/**
 * Les entrées des cibles, par effet identique : `partial` quand une partie seulement la donne. Elle ne compte alors pas,
 * sauf celle qui se dit `anyTarget` (Braced : une seule cible suffit à pénaliser l'attaque).
 */
function fromTargets(subject: RollSubject, targets: Target[]): Group[] {
  const groups = new Map<string, Group & { targets: Set<string> }>();
  if (!subject.attack) return [];
  for (const { uuid, grants, hidden, inReach } of targets) {
    if (hidden) continue;
    for (const entry of grants) {
      if (!matches(entry, subject) || (entry.reach && inReach !== true)) continue;
      const id = key(entry);
      const group = groups.get(id) ?? {
        entries: [],
        counted: true,
        outcome: null,
        targets: new Set<string>(),
      };
      groups.set(id, group);
      group.targets.add(uuid);
      group.entries.push({ ...entry, outcome: 'applied', target: uuid });
    }
  }
  return [...groups.values()].map(({ targets: given, ...group }) => {
    if (given.size < targets.length) {
      const counted = group.entries.some(({ anyTarget }) => anyTarget);
      return { ...group, counted, partial: true };
    }
    const doubtful = subject.doubtful && group.entries.some(({ attack }) => attack === 'melee');
    return doubtful ? { ...group, counted: false, outcome: 'note' } : group;
  });
}

/** Un avantage et un désavantage s'annulent un pour un ; de ce qui reste, un seul va sur le dé. */
function combine(groups: Group[]): 'advantage' | 'disadvantage' | 'none' {
  const left: Group[] = [];
  for (const group of groups) {
    const kind = group.entries[0]!.kind;
    const rival = left.findIndex((other) => other.entries[0]!.kind !== kind);
    if (rival < 0) left.push(group);
    else {
      group.outcome = 'cancelled';
      left.splice(rival, 1)[0]!.outcome = 'cancelled';
    }
  }
  left.forEach((group, index) => (group.outcome = index ? 'spare' : 'applied'));
  return (left[0]?.entries[0]!.kind as 'advantage' | 'disadvantage' | undefined) ?? 'none';
}

/** `own` : ce qui joue par défaut sur les jets du lanceur. */
export function resolveRoll(
  own: RollModifier[],
  subject: RollSubject,
  targets: Target[] = [],
): ResolvedRoll {
  const mine: Group[] = own
    .filter((entry) => matches(entry, subject))
    .map((entry) => {
      // La posture abaisse le seuil : depuis celui de l'action quand elle en a un.
      const lowered =
        entry.id.startsWith(`${STANCE_MODALITY}:`) &&
        entry.kind === 'opportunity' &&
        subject.opportunity !== null;
      const value = lowered
        ? subject.opportunity! - (BASE_OPPORTUNITY - entry.value!)
        : entry.value;
      const resolved: Resolved = {
        ...entry,
        ...(lowered ? { value: value! } : {}),
        outcome: 'applied',
      };
      return { entries: [resolved], counted: true, outcome: null };
    });
  const groups = [...mine, ...fromTargets(subject, targets)];
  // Une même entrée écrite pour deux portées (compétences et attaques) ne compte qu'une fois.
  const seen = new Set<string>();
  const unique = groups.filter(({ entries }) => {
    const [first] = entries;
    if (first!.target) return true;
    const id = JSON.stringify([first!.source.uuid, first!.kind, first!.value, first!.die]);
    const fresh = !first!.id.startsWith(`${STANCE_MODALITY}:`) || !seen.has(id);
    seen.add(id);
    return fresh;
  });

  const counted = unique.filter((group) => group.counted);
  const of = (kinds: RollModifier['kind'][], die: string) =>
    counted.filter(
      ({ entries: [first] }) => kinds.includes(first!.kind) && (first!.die ?? 'd20') === die,
    );
  const d20 = combine(of(['advantage', 'disadvantage'], 'd20'));
  const plot = combine(of(['advantage', 'disadvantage'], 'plot'));

  const values = (kind: RollModifier['kind']) =>
    counted
      .filter(({ entries: [first] }) => first!.kind === kind)
      .map(({ entries: [first] }) => first!.value ?? 0);
  const sum = (kind: RollModifier['kind']) => values(kind).reduce((a, b) => a + b, 0);
  const extreme = (kind: RollModifier['kind'], pick: (...all: number[]) => number) => {
    const found = values(kind);
    return found.length ? pick(...found) : null;
  };

  return {
    d20,
    plot,
    bonus: sum('bonus'),
    penalty: sum('penalty'),
    opportunity: extreme('opportunity', Math.min),
    complication: extreme('complication', Math.max),
    modifiers: unique.flatMap(({ entries, outcome, partial }) =>
      entries.map((entry) => ({
        ...entry,
        outcome: partial ? 'partial' : (outcome ?? (entry.kind === 'note' ? 'note' : 'applied')),
      })),
    ),
  };
}
