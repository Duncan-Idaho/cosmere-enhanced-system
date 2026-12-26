// Ce que chaque état fait, en données : ce que le socle écrit dans l'effet qui le porte (docs/api.md, § 3).
import type { Contributions, StateDefinition, StatusId } from '../api/types';

interface Options extends Partial<Pick<StateDefinition, 'valued' | 'stackable' | 'duration'>> {
  /** À augmenter quand la règle est corrigée. */
  version?: number;
}

const define = (
  status: StatusId,
  changes: Contributions = {},
  { valued = false, stackable = false, version = 1, ...rest }: Options = {},
): StateDefinition => ({ status, valued, stackable, changes, version, ...rest });

// `text` est ici une clé de traduction : elle est traduite quand la donnée est publiée.
const LIST: StateDefinition[] = [
  define('afflicted', {}, { valued: true }),
  define('blind'),
  define(
    'braced',
    { grants: [{ kind: 'disadvantage', attack: true, anyTarget: true }] },
    { version: 2 },
  ),
  define('burrowing'),
  define('dead'),
  define('depleted', {}, { valued: true }),
  define('determined', { rolls: [{ kind: 'note', text: 'CES.Rolls.Determined' }] }),
  define('diminished', {}, { valued: true }),
  define('disoriented', {
    rolls: [
      { kind: 'disadvantage', skills: ['prc'] },
      { kind: 'note', text: 'CES.Rolls.Disoriented' },
    ],
    actions: [{ reactionsLost: 1 }],
  }),
  define('empowered', { rolls: [{ kind: 'advantage' }] }),
  define('enhanced', {}, { valued: true }),
  define(
    'exhausted',
    { rolls: [{ kind: 'penalty', value: 1, perLevel: true }] },
    { stackable: true },
  ),
  define('flying'),
  define('focused', { costs: [{ resource: 'foc', delta: -1, last: true }] }),
  define('hidden'),
  define('immobilized', { speed: [{ kind: 'none' }] }),
  define('invisible'),
  define('prone', {
    grants: [{ kind: 'advantage', attack: 'melee', reach: true }],
    speed: [{ kind: 'half' }],
  }),
  define('restrained', {
    rolls: [{ kind: 'disadvantage', text: 'CES.Rolls.Restrained' }],
    speed: [{ kind: 'fixedOnly' }],
  }),
  define('slowed', { speed: [{ kind: 'half' }] }),
  define('stunned', { actions: [{ actionsLost: 2, reactionsLost: 1 }] }),
  define('surprised', { actions: [{ actionsLost: 1, reactionsLost: 1, fastTurn: false }] }),
  // Les actions encore permises le disent elles-mêmes (`allowedWhile`, docs/api.md, § 7).
  define(
    'unconscious',
    { speed: [{ kind: 'none' }], actions: [{ fastTurn: false, only: [] }] },
    { version: 2 },
  ),
];

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}

export const DEFINITIONS = freeze(
  Object.fromEntries(LIST.map((definition) => [definition.status, definition])),
) as Readonly<Record<StatusId, StateDefinition>>;

export const STATUS_IDS = LIST.map(({ status }) => status);

export const isStatusId = (id: unknown): id is StatusId =>
  typeof id === 'string' && Object.hasOwn(DEFINITIONS, id);
