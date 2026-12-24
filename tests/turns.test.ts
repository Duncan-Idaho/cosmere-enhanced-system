import { describe, expect, it } from 'vitest';
import type { TurnEvent } from '../src/api/types';
import { type CombatSeen, createTracker, type Step, type TurnState } from '../src/turns/detect';
import { createQueue } from '../src/turns/queue';

const seen = (round: number, turn: number | null, started = round > 0): CombatSeen => ({
  started,
  round,
  turn,
});
const state = (round: number, turn: number | null, combatantId: string | null): TurnState => ({
  round,
  turn,
  combatantId,
});
const text = (steps: Step[]) =>
  steps.map(({ step, round, combatant, speed }) =>
    [step, round, combatant, speed ?? null].filter((part) => part !== null).join(' '),
  );

describe('étapes, système seul', () => {
  it('un tour finit quand le suivant commence, quand le round change ou quand la rencontre finit', () => {
    const tracker = createTracker(seen(0, null));
    expect(text(tracker.combat(seen(1, 0)))).toEqual(['combatStart 1', 'roundStart 1']);
    // Le système annonce un changement de tour au début de la rencontre : ce n'est le tour de personne.
    expect(tracker.turnChange(seen(1, 0), state(0, null, null), state(1, 0, 'a'))).toEqual([]);
    expect(tracker.current()).toBeNull();

    expect(text(tracker.activated(seen(1, 0), 'a'))).toEqual(['turnStart 1 a']);
    expect(tracker.current()).toEqual({ combatant: 'a' });
    expect(text(tracker.activated(seen(1, 0), 'b'))).toEqual(['turnEnd 1 a', 'turnStart 1 b']);

    expect(text(tracker.combat(seen(2, 0)))).toEqual(['turnEnd 1 b', 'roundEnd 1', 'roundStart 2']);
    expect(tracker.turnChange(seen(2, 0), state(1, 0, 'a'), state(2, 0, 'a'))).toEqual([]);

    expect(text(tracker.activated(seen(2, 0), 'boss', 'fast'))).toEqual(['turnStart 2 boss fast']);
    expect(text(tracker.ended(seen(2, 0), 'a'))).toEqual(['turnEnd 2 boss fast', 'combatEnd 2']);
  });

  it('ne rejoue rien d’une rencontre déjà en cours, ni d’une rencontre jamais lancée', () => {
    const running = createTracker(seen(3, 0));
    expect(running.combat(seen(3, 0))).toEqual([]);
    expect(text(running.activated(seen(3, 0), 'a'))).toEqual(['turnStart 3 a']);

    const idle = createTracker(seen(0, null));
    expect(idle.activated(seen(0, null), 'a')).toEqual([]);
    expect(idle.ended(seen(0, null), null)).toEqual([]);
  });

  it('revient d’un round sans rien rejouer', () => {
    const tracker = createTracker(seen(2, 0));
    tracker.activated(seen(2, 0), 'a');
    expect(tracker.combat(seen(1, 0))).toEqual([]);
    expect(tracker.current()).toBeNull();
  });
});

describe('étapes, avec un suivi qui tient le tour', () => {
  it('suit chaque changement de tour, et ignore le drapeau « a joué »', () => {
    const tracker = createTracker(seen(0, null));
    expect(text(tracker.combat(seen(1, null)))).toEqual(['combatStart 1', 'roundStart 1']);
    expect(tracker.turnChange(seen(1, null), state(0, null, null), state(1, null, null))).toEqual(
      [],
    );
    expect(tracker.activated(seen(1, 0), 'a')).toEqual([]);

    expect(text(tracker.turnChange(seen(1, 0), state(1, null, null), state(1, 0, 'a')))).toEqual([
      'turnStart 1 a',
    ]);
    expect(text(tracker.turnChange(seen(1, null), state(1, 0, 'a'), state(1, null, null)))).toEqual(
      ['turnEnd 1 a'],
    );
    tracker.turnChange(seen(1, 1), state(1, null, null), state(1, 1, 'b'));
    // Un tour pris sans finir le précédent : la fin, puis le début.
    expect(text(tracker.turnChange(seen(1, 2), state(1, 1, 'b'), state(1, 2, 'c')))).toEqual([
      'turnEnd 1 b',
      'turnStart 1 c',
    ]);
  });

  it('finit le tour, puis le round, quel que soit l’ordre d’arrivée des événements', () => {
    for (const gm of [true, false]) {
      const tracker = createTracker(seen(1, null));
      tracker.turnChange(seen(1, 0), state(1, null, null), state(1, 0, 'a'));
      const steps: Step[] = [];
      if (gm) steps.push(...tracker.combat(seen(1, null)));
      steps.push(...tracker.turnChange(seen(1, null), state(1, 0, 'a'), state(1, null, null)));
      if (gm) steps.push(...tracker.combat(seen(2, null)));
      steps.push(...tracker.turnChange(seen(2, null), state(1, null, null), state(2, null, null)));
      if (!gm) steps.push(...tracker.combat(seen(2, null)));
      expect(text(steps)).toEqual(['turnEnd 1 a', 'roundEnd 1', 'roundStart 2']);
    }
  });

  it('finit le tour en cours avec la rencontre, même commencé avant un rechargement', () => {
    const tracker = createTracker(seen(1, null));
    tracker.turnChange(seen(1, 0), state(1, null, null), state(1, 0, 'a'));
    expect(text(tracker.ended(seen(1, 0), 'a'))).toEqual(['turnEnd 1 a', 'combatEnd 1']);

    // Rechargé pendant le tour de `a` : rien ne dit encore qu'un suivi tient le tour.
    const reloaded = createTracker(seen(1, 0));
    expect(
      text(reloaded.turnChange(seen(1, null), state(1, 0, 'a'), state(1, null, null))),
    ).toEqual(['turnEnd 1 a']);
    const direct = createTracker(seen(1, 0));
    expect(text(direct.turnChange(seen(1, 1), state(1, 0, 'a'), state(1, 1, 'b')))).toEqual([
      'turnEnd 1 a',
      'turnStart 1 b',
    ]);
  });
});

const event = (step: TurnEvent['step'], combatant: string | null = null, round = 1): TurnEvent => ({
  step,
  combat: 'c',
  round,
  combatant,
  actor: null,
  token: null,
  speed: null,
  boss: false,
});

describe('file de tours', () => {
  function setup(timeout = 1000) {
    const log: string[] = [];
    const errors: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const queue = createQueue({
      rules: async ({ step, combatant }) => {
        log.push(`règles ${step} ${combatant}`);
        if (step === 'turnEnd') await gate;
        log.push(`règles réglées ${step} ${combatant}`);
      },
      announce: ({ step, combatant }) => void log.push(`annonce ${step} ${combatant}`),
      logError: (context) => void errors.push(context),
      timeout,
    });
    return { queue, log, errors, release };
  }

  it('règle la fin d’un tour en entier avant le début du suivant', async () => {
    const { queue, log, release } = setup();
    queue.on('turnEnd', 'module', async ({ combatant }) => {
      log.push(`travail ${combatant}`);
    });
    void queue.push(event('turnEnd', 'a'));
    void queue.push(event('turnStart', 'b'));
    let settled = false;
    const done = queue.settled('c').then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(log).toEqual(['règles turnEnd a']);
    expect(settled).toBe(false);
    release();
    await done;
    expect(log).toEqual([
      'règles turnEnd a',
      'règles réglées turnEnd a',
      'travail a',
      'annonce turnEnd a',
      'règles turnStart b',
      'règles réglées turnStart b',
      'annonce turnStart b',
    ]);
  });

  it('appelle les travaux dans l’ordre d’inscription, et sait les retirer', async () => {
    const { queue, log } = setup();
    queue.on('turnStart', 'un', () => void log.push('un'));
    const off = queue.on('turnStart', 'deux', () => void log.push('deux'));
    queue.on('turnStart', 'trois', () => void log.push('trois'));
    off();
    await queue.push(event('turnStart', 'a'));
    expect(log.filter((line) => !line.includes(' '))).toEqual(['un', 'trois']);
  });

  it('continue après une erreur ou un travail qui ne finit pas', async () => {
    const { queue, log, errors } = setup(10);
    queue.on('turnStart', 'cassé', () => {
      throw new Error('cassé');
    });
    queue.on('turnStart', 'bloqué', () => new Promise<void>(() => undefined));
    await queue.push(event('turnStart', 'a'));
    expect(errors).toEqual(['turnStart handler cassé', 'turnStart handler bloqué']);
    expect(log.at(-1)).toBe('annonce turnStart a');
  });

  it('ignore une étape signalée déjà vue', async () => {
    const { queue, log } = setup();
    await queue.push(event('turnStart', 'a'));
    expect(await queue.signal(event('turnStart', 'a'))).toBe(false);
    expect(await queue.signal(event('turnStart', 'a', 2))).toBe(true);
    expect(await queue.signal(event('turnStart', 'a', 2))).toBe(false);
    expect(log.filter((line) => line.startsWith('annonce'))).toHaveLength(2);
    queue.forget('c');
    expect(await queue.signal(event('turnStart', 'a'))).toBe(true);
  });
});
