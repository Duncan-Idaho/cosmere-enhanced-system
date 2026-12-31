import { describe, expect, it, vi } from 'vitest';
import type { RuleEvent, RuleMode, RuleRequest, StateChange } from '../src/api/types';
import { createEngine, type RuleCall, type RuleEnvironment } from '../src/rules/engine';

const request = (actor = 'Actor.a', data: Record<string, unknown> = {}): RuleRequest => ({
  rule: 'surprised.turnEnd',
  actor,
  data,
});

function setup(
  mode: RuleMode,
  gm: ReturnType<RuleEnvironment['activeGM']> = 'self',
  owns: boolean | string[] = true,
) {
  const announced: RuleEvent[] = [];
  const forwarded: RuleCall[] = [];
  const lost: RuleCall[] = [];
  const errors: unknown[] = [];
  const engine = createEngine({
    activeGM: () => gm,
    owns: (actor) => (typeof owns === 'boolean' ? owns : owns.includes(actor)),
    forward: async (call) => {
      forwarded.push(call);
      return null;
    },
    lost: async (call) => void lost.push(call),
    mode: () => mode,
    announce: (event) => announced.push(event),
    logError: (_context, error) => errors.push(error),
  });
  return { engine, announced, forwarded, lost, errors };
}

const undo = { type: 'restoreState', actor: 'Actor.a', effect: {} } as const;
const change = { status: 'surprised', undo } as unknown as StateChange;

describe('moteur de règles', () => {
  describe('une règle de qui clique', () => {
    const clicked = { byClicker: true, play: async () => ({ label: 'fait' }) };

    it('se joue chez lui quand il a des droits sur le personnage, avec ou sans MJ', async () => {
      for (const gm of ['other', 'none'] as const) {
        const { engine, announced, forwarded } = setup('auto', gm);
        engine.register('surprised.turnEnd', clicked);
        expect(await engine.trigger(request(), 'x')).toMatchObject({ phase: 'done' });
        expect(await engine.run(request())).toMatchObject({ phase: 'done' });
        expect(announced).toHaveLength(2);
        expect(forwarded).toEqual([]);
      }
    });

    it('passe par le MJ actif sans ces droits', async () => {
      const { engine, announced, forwarded } = setup('auto', 'other', false);
      engine.register('surprised.turnEnd', clicked);
      await engine.trigger(request(), 'x');
      await engine.run(request());
      expect(forwarded.map(({ type }) => type)).toEqual(['trigger', 'run']);
      expect(announced).toEqual([]);
    });

    it('en manuel, est annoncée chez lui', async () => {
      const { engine, announced, forwarded } = setup('manual', 'other');
      engine.register('surprised.turnEnd', clicked);
      expect(await engine.trigger(request(), 'x')).toMatchObject({ phase: 'due' });
      expect(announced).toHaveLength(1);
      expect(forwarded).toEqual([]);
    });
  });

  it('`play` joue la règle même en manuel, chez qui fait le geste s’il a les droits', async () => {
    const own = setup('manual', 'other');
    own.engine.register('surprised.turnEnd', { play: async () => ({ label: 'fait' }) });
    expect(await own.engine.play(request(), 'x')).toMatchObject({ phase: 'done', mode: 'manual' });
    expect(own.forwarded).toEqual([]);

    const reaching = setup('manual', 'other', ['Actor.a']);
    reaching.engine.register('surprised.turnEnd', {
      reach: () => ['Actor.b'],
      play: async () => ({ label: 'fait' }),
    });
    await reaching.engine.play(request(), 'x');
    expect(reaching.forwarded.map(({ type }) => type)).toEqual(['play']);
  });

  it('ne joue ni n’annonce ce que la règle refuse à cet utilisateur', async () => {
    const { engine, announced } = setup('auto');
    const allows = vi.fn((_call: RuleCall, user?: string) => user === 'maître');
    engine.register('surprised.turnEnd', { allows, play: async () => ({ label: 'fait' }) });
    expect(await engine.receive({ type: 'run', request: request() }, 'joueur')).toBeNull();
    expect(await engine.propose(request(), 'x')).toBeNull();
    expect(announced).toEqual([]);
    expect(await engine.receive({ type: 'run', request: request() }, 'maître')).not.toBeNull();
  });

  it('en manuel, annonce la règle sans la jouer', async () => {
    const { engine, announced } = setup('manual');
    const play = vi.fn(async () => ({ label: 'fait' }));
    engine.register('surprised.turnEnd', { play });
    const event = await engine.trigger(request(), 'à faire');
    expect(play).not.toHaveBeenCalled();
    expect(event).toMatchObject({ phase: 'due', mode: 'manual', label: 'à faire', changes: [] });
    expect(announced).toEqual([event]);
  });

  it('en auto, joue la règle puis l’annonce, avec l’annulation de ses changements', async () => {
    const { engine, announced } = setup('auto');
    engine.register('surprised.turnEnd', {
      play: async () => ({ label: 'fait', changes: [change], messages: ['m'] }),
    });
    const event = await engine.trigger(request(), 'à faire');
    expect(event).toMatchObject({ phase: 'done', mode: 'auto', label: 'fait', messages: ['m'] });
    expect(event!.undo).toEqual([undo]);
    expect(announced).toEqual([event]);
  });

  it('`run` joue la règle même en manuel', async () => {
    const { engine } = setup('manual');
    engine.register('surprised.turnEnd', { play: async () => ({ label: 'fait' }) });
    expect(await engine.run(request())).toMatchObject({ phase: 'done', mode: 'manual' });
  });

  it('n’annonce rien quand la règle n’a plus lieu d’être, ou n’a rien fait', async () => {
    for (const mode of ['manual', 'auto'] as const) {
      const { engine, announced } = setup(mode);
      engine.register('surprised.turnEnd', {
        applies: ({ data }) => data.still === true,
        play: async ({ data }) => (data.nothing ? null : { label: 'fait' }),
      });
      expect(await engine.trigger(request(), 'à faire')).toBeNull();
      expect(await engine.run(request('Actor.a', { still: true, nothing: true }))).toBeNull();
      expect(announced).toEqual([]);
    }
  });

  it('annonce `due`, même en auto, une règle qui n’a pas pu agir seule', async () => {
    const { engine } = setup('auto');
    engine.register('surprised.turnEnd', { play: async () => ({ label: 'à la main', due: true }) });
    expect(await engine.trigger(request(), 'x')).toMatchObject({ phase: 'due', mode: 'auto' });
  });

  it('transmet au MJ actif, et ne fait rien sans lui ni droits sur le personnage', async () => {
    const other = setup('auto', 'other', false);
    other.engine.register('surprised.turnEnd', { play: async () => ({ label: 'fait' }) });
    await other.engine.trigger(request(), 'à faire');
    await other.engine.run(request());
    expect(other.forwarded.map(({ type }) => type)).toEqual(['trigger', 'run']);
    expect(other.announced).toEqual([]);
    expect(await other.engine.receive({ type: 'run', request: request() })).toBeNull();

    const none = setup('auto', 'none', false);
    expect(await none.engine.trigger(request(), 'à faire')).toBeNull();
    expect(await none.engine.run(request())).toBeNull();
    // Ce qui aurait eu lieu et se perd est dit.
    expect(none.lost.map(({ type }) => type)).toEqual(['trigger', 'run']);

    const manual = setup('manual', 'none', false);
    await manual.engine.trigger(request(), 'à faire');
    expect(manual.lost).toEqual([]);
    expect(none.forwarded).toEqual([]);
  });

  it('un geste se joue et s’annonce chez son auteur, même avec un MJ ; `run` va au MJ', async () => {
    const { engine, announced, forwarded } = setup('auto', 'other');
    engine.register('surprised.turnEnd', { play: async () => ({ label: 'fait' }) });
    expect(await engine.trigger(request(), 'x')).toMatchObject({ phase: 'done' });
    expect(await engine.propose(request(), 'x')).toMatchObject({ phase: 'due' });
    expect(announced).toHaveLength(2);
    expect(forwarded).toEqual([]);
    await engine.run(request());
    expect(forwarded.map(({ type }) => type)).toEqual(['run']);
  });

  it('va au MJ quand la règle écrirait sur un personnage sans droits ; l’annoncer reste ici', async () => {
    const rule = {
      reach: ({ data }: RuleRequest) => data.targets as string[],
      play: async () => ({ label: 'fait' }),
    };
    const aim = (target: string) => request('Actor.a', { targets: [target] });
    const { engine, forwarded } = setup('auto', 'other', ['Actor.a', 'Actor.b']);
    engine.register('surprised.turnEnd', rule);
    expect(await engine.trigger(aim('Actor.b'), 'x')).toMatchObject({ phase: 'done' });
    expect(await engine.propose(aim('Actor.c'), 'x')).toMatchObject({ phase: 'due' });
    expect(forwarded).toEqual([]);
    await engine.trigger(aim('Actor.c'), 'x');
    expect(forwarded).toHaveLength(1);

    // Sans MJ, la règle fait ce qu'elle peut.
    const alone = setup('auto', 'none', ['Actor.a']);
    alone.engine.register('surprised.turnEnd', rule);
    expect(await alone.engine.trigger(aim('Actor.c'), 'x')).toMatchObject({ phase: 'done' });
  });

  it('sans MJ actif, joue la règle chez qui a des droits sur le personnage', async () => {
    const auto = setup('auto', 'none');
    auto.engine.register('surprised.turnEnd', { play: async () => ({ label: 'fait' }) });
    expect(await auto.engine.trigger(request(), 'x')).toMatchObject({ phase: 'done' });
    expect(auto.forwarded).toEqual([]);

    const play = vi.fn(async () => ({ label: 'fait' }));
    const manual = setup('manual', 'none');
    manual.engine.register('surprised.turnEnd', { play });
    expect(await manual.engine.trigger(request(), 'x')).toMatchObject({ phase: 'due' });
    expect(play).not.toHaveBeenCalled();
    expect(await manual.engine.run(request())).toMatchObject({ phase: 'done' });
  });

  it('fait passer les règles d’un même personnage l’une après l’autre, et attend la fin de toutes', async () => {
    const { engine } = setup('auto');
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    engine.register('surprised.turnEnd', {
      play: async ({ actor, data }) => {
        order.push(`début ${actor} ${String(data.n)}`);
        if (data.n === 1) await gate;
        order.push(`fin ${actor} ${String(data.n)}`);
        return { label: 'fait' };
      },
    });
    void engine.trigger(request('Actor.a', { n: 1 }), '');
    void engine.trigger(request('Actor.a', { n: 2 }), '');
    void engine.trigger(request('Actor.b', { n: 3 }), '');
    let settled = false;
    const done = engine.settled().then(() => (settled = true));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve));
    expect(order).toEqual(['début Actor.a 1', 'début Actor.b 3', 'fin Actor.b 3']);
    expect(settled).toBe(false);
    release();
    await done;
    expect(order.slice(3)).toEqual(['fin Actor.a 1', 'début Actor.a 2', 'fin Actor.a 2']);
  });

  it('écrit l’erreur d’une règle déclenchée et continue ; `run` la rend', async () => {
    const { engine, errors } = setup('auto');
    engine.register('surprised.turnEnd', {
      play: async ({ data }) => {
        if (data.fail) throw new Error('cassé');
        return { label: 'fait' };
      },
    });
    expect(await engine.trigger(request('Actor.a', { fail: true }), '')).toBeNull();
    expect(errors).toHaveLength(1);
    await expect(engine.run(request('Actor.a', { fail: true }))).rejects.toThrow('cassé');
    expect(await engine.trigger(request(), '')).toMatchObject({ phase: 'done' });
  });
});

describe('proposer une règle', () => {
  it('annonce `due` même en auto, sans jouer ; `run` la joue ensuite', async () => {
    const { engine, announced } = setup('auto');
    const play = vi.fn(async () => ({ label: 'fait' }));
    engine.register('surprised.turnEnd', { play });
    const event = await engine.propose(request(), 'à faire');
    expect(play).not.toHaveBeenCalled();
    expect(event).toMatchObject({ phase: 'due', mode: 'auto', label: 'à faire' });
    expect(announced).toEqual([event]);
    expect(await engine.run(event!.request)).toMatchObject({ phase: 'done' });
  });
});
