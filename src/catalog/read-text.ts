// Le repli du catalogue : trouver dans le texte d'un pouvoir les états qu'il pose. Sans Foundry. Les textes sont en
// anglais. Afflicted se lit avec son montant, même quand il est au choix du lanceur ; les autres états seulement dans
// une phrase sans condition ni choix. Une lecture reste une supposition : à proposer, jamais à appliquer seule.
import type { EffectTemplate, StateDuration, StatusId } from '../api/types';
import { MODULE_ID } from '../constants';
import { sha256 } from './fingerprint';

/** Les valeurs de qui utilise le pouvoir. */
export interface Resolver {
  /** Une compétence, par son identifiant. */
  skill(id: string): { rank: number; mod: number } | undefined;
  /** Une référence `@…` d'un jet. */
  data(path: string): number | undefined;
}

export interface PowerText {
  html: string;
  /** Le pouvoir fait un test ou des dégâts : l'état va aux cibles touchées. */
  rolled: boolean;
}

const SKILLS: Record<string, string> = {
  agility: 'agi',
  athletics: 'ath',
  'heavy weaponry': 'hwp',
  'light weaponry': 'lwp',
  stealth: 'stl',
  thievery: 'thv',
  crafting: 'cra',
  deduction: 'ded',
  discipline: 'dis',
  intimidation: 'inm',
  lore: 'lor',
  medicine: 'med',
  deception: 'dec',
  insight: 'ins',
  leadership: 'lea',
  perception: 'prc',
  persuasion: 'prs',
  survival: 'sur',
};
/**
 * Les compétences qu'un livre ajoute : leur nom ne s'écrit pas ici. Clé : début du SHA-256 de
 * `cosmere-enhanced-system/skill:<nom en minuscules>`.
 */
const BOOK_SKILLS: Record<string, string> = {
  db2334ac5c5c2c69: 'adh',
  ee4f77c0ade016e0: 'grv',
  '1d34f042355ef397': 'ill',
  '3e47fe196128f349': 'trs',
  '8a6fefee1ad4f741': 'trp',
  '5cba64048ed03519': 'chs',
  '88d91e590320e8d8': 'dvs',
  '6b99becde415d746': 'abr',
  '44d0e9fb61895691': 'tsn',
  '3e9cb470d8f55585': 'prg',
};
const skillId = (name = ''): string => {
  const lower = name.toLowerCase();
  return SKILLS[lower] ?? BOOK_SKILLS[sha256(`${MODULE_ID}/skill:${lower}`).slice(0, 16)] ?? '';
};
const ATTRIBUTES: Record<string, string> = {
  strength: 'str',
  speed: 'spd',
  intellect: 'int',
  willpower: 'wil',
  awareness: 'awa',
  presence: 'pre',
};

/** Le texte à plat ; les jets en ligne deviennent `[formule]`. */
const plain = (html: string): string =>
  html
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/\[\[lookup [^\]]*\]\](?:\{([^}]*)\})?/gi, '$1')
    .replace(
      /\[\[(?!\[)\s*(?:\/(?:r|roll|damage)\b|damage\b)?\s*([^[\]]*)\]\](?:\{[^}]*\})?/gi,
      '[$1]',
    )
    .replace(/<\/(?:p|li|div|h\d|tr)>/gi, '. ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '’')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

// Afflicted ----------------------------------------------------------------------------------------------------------

type Amount = { formula: string | null; damageType: string | null };

const TYPES = String.raw`(vital|energy|impact|keen|spirit)`;
/** Devant le mot : on retire, ignore ou mentionne l'état, on ne le pose pas. */
const NOT_POSING =
  /\b(?:remove[sd]?|removing|end(?:s|ed|ing)?|ignore[sd]?|cure[sd]?|lose[sd]?|immune to|no longer|cannot be|can['’]t be|while|whose|if (?:you['’]re|you are|it is|they are|the target is))\s+(?:(?:the|a|an|one|any|all|your|their|its|target['’]s|of)\s+){0,3}$/i;
/** Sans montant entre crochets, seul un verbe de pose fait chercher la suite. */
const POSING = /\b(?:becomes?|make[sd]?(?:\s+\w+){1,3})\s+$/i;
const SKILL = String.raw`([a-z]+(?: weaponry)?)`;
const SUBJECT = String.raw`(?:(?:your|its|their|the [a-z]+['’]s) )?`;
const RANK = new RegExp(`^${SUBJECT}(?:ranks? in ${SKILL}|${SKILL} ranks?)$`, 'i');
const MOD = new RegExp(`^${SUBJECT}${SKILL} mod(?:ifier)?$`, 'i');

/** Un terme sans dés, calculé ; `undefined` : illisible. */
function constant(text: string, resolver: Resolver): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const path = /^@(?:actor\.)?([\w.]+)$/.exec(text)?.[1];
  if (path) return resolver.data(path);
  const skill = (name?: string) => resolver.skill(skillId(name));
  const rank = RANK.exec(text);
  if (rank) return skill(rank[1] ?? rank[2])?.rank;
  const mod = MOD.exec(text);
  return mod ? skill(mod[1])?.mod : undefined;
}

/** `NdM+K` ou `K` ; `null` si un terme ne se calcule pas. */
export function computeFormula(text: string, resolver: Resolver): string | null {
  const parts = text.trim().split(/\s*([+−-])\s*/);
  let dice = '';
  let total = 0;
  for (let index = 0; index < parts.length; index += 2) {
    const sign = index && parts[index - 1] !== '+' ? -1 : 1;
    const term = parts[index]!.trim();
    if (/^\d*d\d+$/i.test(term)) {
      if (dice || sign < 0) return null;
      dice = term.toLowerCase().replace(/^d/, '1d');
      continue;
    }
    const value = constant(term, resolver);
    if (value === undefined) return null;
    total += sign * value;
  }
  if (!dice) return String(Math.max(total, 0));
  return total ? `${dice}${total > 0 ? '+' : '-'}${Math.abs(total)}` : dice;
}

/** Le contenu du crochet ouvert en tête de `text`, et ce qui le suit. */
function bracket(text: string): { inside: string; after: string } | null {
  if (!text.startsWith('[')) return null;
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '[') depth++;
    if (text[index] === ']' && --depth === 0) {
      return { inside: text.slice(1, index), after: text.slice(index + 1) };
    }
  }
  return null;
}

function readAmount(before: string, after: string, resolver: Resolver): Amount | null {
  const found = bracket(after.trimStart());
  if (found) {
    const { inside } = found;
    const type = new RegExp(String.raw`\b${TYPES}\b`, 'i').exec(inside)?.[1];
    const next = new RegExp(String.raw`^\s*${TYPES}\b`, 'i').exec(found.after)?.[1];
    const text = inside
      .replace(/[[\]]/g, ' ')
      .replace(new RegExp(String.raw`\b${TYPES}\b`, 'gi'), ' ')
      .replace(/\b(?:average|damage|equal to)\b/gi, ' ')
      .replace(/\s+/g, ' ');
    // Un crochet qui n'annonce ni montant ni type n'est pas un montant d'état.
    if (!type && !/\bdamage\b|\d/i.test(inside)) return null;
    return {
      formula: computeFormula(text, resolver),
      damageType: (type ?? next)?.toLowerCase() ?? null,
    };
  }
  if (!POSING.test(before)) return null;
  const later = new RegExp(
    String.raw`\b${TYPES}?\s*damage equal to ([^.;,:]*?)(?=[.;,:]| until | for |$)`,
    'i',
  ).exec(after.split(/afflicted/i)[0]!);
  if (!later) return null;
  return {
    formula: computeFormula(later[2]!, resolver),
    damageType: later[1]?.toLowerCase() ?? null,
  };
}

function readAfflicted(text: string, on: EffectTemplate['on'], resolver: Resolver) {
  const found: EffectTemplate[] = [];
  for (const { index } of text.matchAll(/\bafflicted\b/gi)) {
    const before = text.slice(0, index);
    if (NOT_POSING.test(before)) continue;
    const after = text.slice(index + 'afflicted'.length);
    const amount = readAmount(before, after, resolver);
    if (!amount) continue;
    const { formula, damageType } = amount;
    found.push({
      status: 'afflicted',
      target: 'targets',
      on,
      // Un montant ou un type que le texte ne dit pas : sans valeur, à demander ; ce qui se lit est rendu à part.
      ...(formula && damageType
        ? { value: { formula, damageType } }
        : formula
          ? { partialValue: { formula } }
          : damageType
            ? { partialValue: { damageType } }
            : {}),
      ...readDuration(after, 'targets'),
    });
  }
  return found;
}

// Les autres états ---------------------------------------------------------------------------------------------------

const PLAIN_STATES =
  'determined|disoriented|empowered|exhausted|focused|immobilized|prone|restrained|slowed|stunned|surprised|unconscious';
const STATE = String.raw`(?:(${PLAIN_STATES})(?:\s*\[\s*[−-]\s*(\d{1,2})\s*\])?|(enhanced|diminished)\s*\[\s*([a-z]+)\s*[+−-]\s*(\d+)\s*\])`;
/** Une condition, un choix ou une dépense devant l'état : rien n'est sûr. */
const DOUBT =
  /\b(?:can|may|might|could|if|unless|while|when|whenever|instead|or|either|choose|must|spend|already|until|no longer|not|on a failure)\b|n['’]t\b/i;
const POSES: { target: EffectTemplate['target']; verb: RegExp; lasting?: true }[] = [
  {
    target: 'targets',
    verb: /\b(?:(?:the|each) targets?(?: also)? becomes?(?: also)?|knock(?:s|ing)? the target) $/i,
  },
  // « is » décrit l'état, sauf quand la phrase lui donne une fin.
  { target: 'targets', verb: /\b(?:the|each) targets? (?:is|are)(?: also)? $/i, lasting: true },
  { target: 'self', verb: /\byou(?: also)? become(?: also)? $/i },
];

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };

/** La fin dite après l'état, dans la même phrase. */
function readDuration(
  after: string,
  target: EffectTemplate['target'],
): Pick<EffectTemplate, 'duration' | 'turnOf'> {
  const sentence = after.split(/[.;](?:\s|$)/)[0]!;
  const turn =
    /\buntil the (end|start) of (your|their|its|the target['’]s|(?:each|that) target['’]s|(?:the )?[a-z][\w ]*['’]s) next turn\b/i.exec(
      sentence,
    );
  if (turn) {
    const end = turn[1]!.toLowerCase() === 'end';
    const duration: Partial<StateDuration> = end
      ? { value: 1, units: 'turns', expiry: 'turnEnd' }
      : { value: null, expiry: 'turnStart' };
    // « your », ou le nom de l'adversaire qui agit : le tour de qui utilise le pouvoir.
    const origin = target === 'targets' && !/^(?:their|its|.*target['’]s)$/i.test(turn[2]!);
    return { duration, ...(origin ? { turnOf: 'origin' as const } : {}) };
  }
  const count = /\bfor (\d+|an?|one|two|three) (round|minute|hour)s?\b/i.exec(sentence);
  if (!count) return {};
  const value = NUMBERS[count[1]!.toLowerCase()] ?? Number(count[1]);
  return {
    duration: { value, units: `${count[2]!.toLowerCase()}s` as StateDuration['units'] },
  };
}

function readPlain(text: string, on: EffectTemplate['on']): EffectTemplate[] {
  const found: EffectTemplate[] = [];
  for (const sentence of text.split(/(?<=[.;:])\s/)) {
    for (const first of sentence.matchAll(new RegExp(String.raw`\b${STATE}`, 'gi'))) {
      const before = sentence.slice(0, first.index);
      const ends = /\b(?:until|for)\b/i.test(sentence.slice(first.index));
      const pose = POSES.find(({ verb, lasting }) => verb.test(before) && (!lasting || ends));
      const tested = /\bon a (?:hit|success)\b/i.test(before);
      // Un état pour soi dépend d'un jet, ou le jet n'est pas celui du pouvoir : on ne sait pas s'il est posé.
      if (!pose || DOUBT.test(before) || (tested && (pose.target === 'self' || on === 'use'))) {
        continue;
      }
      // « Enhanced [Strength +1] and Enhanced [Speed +1] » : la liste entière, ou rien si elle est au choix.
      const list = new RegExp(
        String.raw`^${STATE}(?:(?:, and|,| and) (?:becomes? )?${STATE})*`,
        'i',
      ).exec(sentence.slice(first.index))![0];
      const after = sentence.slice(first.index + list.length);
      if (/^\s*,?\s*or\b/i.test(after)) continue;
      const end = readDuration(after, pose.target);
      const common = { target: pose.target, on: pose.target === 'self' ? ('use' as const) : on };
      for (const state of list.matchAll(new RegExp(STATE, 'gi'))) {
        const [, status, level, valued, name, amount] = state;
        if (valued) {
          const attribute = ATTRIBUTES[name!.toLowerCase()];
          if (!attribute) continue;
          found.push({
            status: valued.toLowerCase() as StatusId,
            ...common,
            value: { attribute, amount: Number(amount) },
            ...end,
          });
        } else {
          for (let left = Number(level ?? 1); left > 0; left--) {
            found.push({ status: status!.toLowerCase() as StatusId, ...common, ...end });
          }
        }
      }
    }
  }
  return found;
}

/** Ce que ce texte pose. Le même Afflicted dit deux fois ne compte qu'une fois. */
export function readEffects({ html, rolled }: PowerText, resolver: Resolver): EffectTemplate[] {
  const text = plain(html);
  const on = rolled ? 'hit' : 'use';
  const afflicted = new Map(
    readAfflicted(text, on, resolver).map((effect) => [
      JSON.stringify(effect.value ?? effect.partialValue),
      effect,
    ]),
  );
  return [...afflicted.values(), ...readPlain(text, on)];
}
