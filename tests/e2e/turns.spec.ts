// Les tours : la fin d'un tour est réglée avant le début du suivant ; règles de tour en manuel et en auto ; avec le
// système seul et avec Advanced Encounters, boss à deux tours compris. Gestes à la souris dans le suivi de combat.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { ENCOUNTERS } from './modules';
import { MODULE_ID, WORLD } from './world';

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) await stopRecording(page);
});

const names = { id: MODULE_ID, ...WORLD };

/** Le personnage d'essai : Surprised, Afflicted [1d4 vital], Empowered, investiture à 1 sur 5. */
const prepare = (page: Page) =>
  page.evaluate(async ({ id, character }) => {
    const ces = game.modules.get(id).api;
    const actor = game.actors.getName(character);
    // En deux écritures : le système borne la valeur au maximum d'avant.
    await actor.update({ 'system.resources.inv.max': { useOverride: true, override: 5 } });
    await actor.update({ 'system.resources.hea.max': { useOverride: true, override: 20 } });
    await actor.update({ 'system.resources.inv.value': 1, 'system.resources.hea.value': 12 });
    if (actor.system.resources.inv.value !== 1) throw new Error('investiture non préparée');
    await ces.states.apply(actor, 'surprised');
    await ces.states.apply(actor, 'afflicted', { value: { formula: '1d4', damageType: 'vital' } });
    await ces.states.apply(actor, 'empowered');
  }, names);

const read = (page: Page, name = HERO) =>
  page.evaluate(
    ({ id, name }) => {
      const actor = game.actors.getName(name);
      const { hea, inv } = actor.system.resources;
      return {
        surprised: actor.statuses.has('surprised') as boolean,
        health: hea.value as number,
        investiture: inv.value as number,
        speed: actor.system.movement.walk.rate.value as number,
        messages: game.messages.map(
          (message: any) => (message.flags['cosmere-rpg']?.message?.type ?? 'autre') as string,
        ),
        ours: game.messages.filter((message: any) => message.flags[id]).length as number,
      };
    },
    { id: MODULE_ID, name },
  );

const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(([id, mode]) => game.settings.set(id, 'automation', { default: mode, rules: {} }), [
    MODULE_ID,
    mode,
  ] as const);

test('tout en manuel, système seul : les étapes et les règles sont annoncées, le jeu ne change pas', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  const before = await read(gm.page);
  const combat = await seat(gm.page, player.page);
  for (const { page } of [gm, player]) await record(page);

  await combat.start();
  expect(await taken(gm.page)).toEqual([
    `rule empowered.refill due ${HERO}`,
    'turn combatStart 1',
    'turn roundStart 1',
  ]);

  await combat.activate(player.page, HERO);
  expect(await taken(gm.page)).toEqual([
    `rule empowered.refill due ${HERO}`,
    `turn turnStart 1 ${HERO}`,
  ]);
  expect(
    await player.page.evaluate((id) => {
      const turn = game.modules.get(id).api.turns.current();
      return [turn.step, fromUuidSync(turn.actor).name, fromUuidSync(turn.token).name];
    }, MODULE_ID),
  ).toEqual(['turnStart', HERO, HERO]);

  // Le tour suivant commence : celui du personnage finit d'abord.
  await combat.activate(gm.page, FOE);
  expect(await taken(gm.page)).toEqual([
    `rule surprised.turnEnd due ${HERO}`,
    `rule afflicted.turnEnd due ${HERO}`,
    `turn turnEnd 1 ${HERO}`,
    `turn turnStart 1 ${FOE}`,
  ]);

  await combat.nextRound();
  expect(await taken(gm.page)).toEqual([
    `turn turnEnd 1 ${FOE}`,
    'turn roundEnd 1',
    'turn roundStart 2',
  ]);
  await combat.activate(gm.page, ALLY);
  await combat.end();
  expect(await taken(gm.page)).toEqual([
    `turn turnStart 2 ${ALLY}`,
    `turn turnEnd 2 ${ALLY}`,
    'turn combatEnd 2',
  ]);

  // Rien n'a changé, aucune carte ; les annonces de tour et de règle ne partent que chez le MJ actif.
  expect(await read(gm.page)).toEqual(before);
  expect(before.messages).toEqual([]);
  expect(await read(player.page)).toEqual(before);
  expect(await taken(player.page)).toEqual([]);
});

test('en auto, système seul : la fin du tour est réglée avant le début du suivant', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await automate(gm.page, 'auto');
  const before = await read(gm.page);
  const combat = await seat(gm.page, player.page);
  await record(gm.page);
  // Un autre module inscrit un travail lent à la fin du tour : le début du tour suivant l'attend.
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    const ces = game.modules.get(id).api;
    g.__cesOff = ces.turns.on('turnEnd', 'banc', async (turn: any) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const actor = fromUuidSync(turn.actor);
      g.__ces.log.push(
        `travail turnEnd ${actor.name} surprised=${actor.statuses.has('surprised')}`,
      );
    });
  }, MODULE_ID);

  try {
    await combat.start();
    expect(await taken(gm.page)).toEqual([
      `rule empowered.refill done ${HERO}`,
      'turn combatStart 1',
      'turn roundStart 1',
    ]);
    expect((await read(gm.page)).investiture).toBe(5);

    await gm.page.evaluate(
      ({ character }) => game.actors.getName(character).update({ 'system.resources.inv.value': 2 }),
      names,
    );
    await combat.activate(player.page, HERO);
    expect(await taken(gm.page)).toEqual([
      `rule empowered.refill done ${HERO}`,
      `turn turnStart 1 ${HERO}`,
    ]);
    expect((await read(player.page)).investiture).toBe(5);
    expect((await read(gm.page)).surprised).toBe(true);

    await combat.activate(gm.page, FOE);
    expect(await taken(gm.page)).toEqual([
      `state surprised removed surprised.turnEnd ${HERO}`,
      `rule surprised.turnEnd done ${HERO}`,
      `rule afflicted.turnEnd done ${HERO}`,
      `travail turnEnd ${HERO} surprised=false`,
      `turn turnEnd 1 ${HERO}`,
      `turn turnStart 1 ${FOE}`,
    ]);
    const after = await read(gm.page);
    expect(after.surprised).toBe(false);
    // Le jet et les dégâts subis : deux cartes du système, aucune du module.
    expect(after.messages).toEqual(['action', 'taken']);
    expect(after.ours).toBe(0);
    expect(after.health).toBeLessThan(before.health);
    expect(await read(player.page)).toEqual(after);

    // Surprised reçu pendant un tour reste à la fin de ce tour, et finit avec le suivant.
    await combat.nextRound();
    await combat.activate(player.page, HERO);
    await gm.page.evaluate(
      ({ id, character }) =>
        game.modules.get(id).api.states.apply(game.actors.getName(character), 'surprised'),
      names,
    );
    await combat.nextRound();
    expect((await read(gm.page)).surprised).toBe(true);
    await combat.activate(player.page, HERO);
    await combat.end();
    expect((await read(gm.page)).surprised).toBe(false);
  } finally {
    await gm.page.evaluate(() => (globalThis as any).__cesOff?.());
  }
});

/** Un effet « vitesse −5 », sans état, qui finit au début du prochain tour du porteur : le malus d'après s'être relevé. */
const slowDown = (page: Page) =>
  page.evaluate(async ({ id, character }) => {
    const duration = { value: null, units: 'seconds', expiry: 'turnStart' };
    const start = {
      combat: game.combat.id,
      combatant: null,
      round: game.combat.round,
      turn: null,
      time: game.time.worldTime,
    };
    await game.actors.getName(character).createEmbeddedDocuments('ActiveEffect', [
      {
        name: 'Relevé',
        changes: [{ key: 'system.movement.walk.rate.bonus', mode: 2, value: '-5' }],
        ...(game.release.generation < 14
          ? { flags: { [id]: { duration, start } } }
          : { duration, start }),
      },
    ]);
  }, names);

test('système seul : une durée finit à son événement, et Afflicted qui fait tomber à 0 est réglé avant l’annonce', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  const combat = await seat(gm.page, player.page);
  await combat.start();
  const speed = (await read(gm.page)).speed;

  // Posés pendant le tour de l'adversaire : le malus finit au début du tour du personnage, Slowed à la fin de celui
  // de l'adversaire, sur le tour de qui se compte sa durée.
  await combat.activate(gm.page, FOE);
  await slowDown(gm.page);
  await expect.poll(async () => (await read(player.page)).speed).toBe(speed - 5);
  await gm.page.evaluate(
    async ({ id, character, foe }) => {
      const ces = game.modules.get(id).api;
      const origin = game.combat.combatants.find((combatant: any) => combatant.name === foe);
      await ces.states.apply(game.actors.getName(character), 'slowed', {
        duration: { expiry: 'turnEnd' },
        start: { combatant: origin.id },
      });
    },
    { ...names, foe: FOE },
  );
  const slowed = (page: Page) =>
    page.evaluate(
      ({ id, character }) =>
        game.modules.get(id).api.states.has(game.actors.getName(character), 'slowed'),
      names,
    );
  await expect.poll(() => slowed(player.page)).toBe(true);

  await record(gm.page);
  await combat.activate(player.page, HERO);
  expect(await taken(gm.page)).toEqual([
    `state slowed ${await gm.page.evaluate(() => (game.release.generation < 14 ? 'removed' : 'suspended'))} duration ${HERO}`,
    `turn turnEnd 1 ${FOE}`,
    `turn turnStart 1 ${HERO}`,
  ]);
  expect(await slowed(player.page)).toBe(false);
  expect((await read(gm.page)).speed).toBe(speed);
  expect((await read(player.page)).speed).toBe(speed);

  // Afflicted fait tomber le personnage à 0 : Unconscious est posé avant que la fin du tour ne soit annoncée, et la
  // fin de tour d'un personnage inconscient dit de qui il s'agit.
  await gm.page.evaluate(async ({ id, character }) => {
    const actor = game.actors.getName(character);
    await actor.update({ 'system.resources.hea.max': { useOverride: true, override: 20 } });
    await actor.update({ 'system.resources.hea.value': 1 });
    await game.modules
      .get(id)
      .api.states.apply(actor, 'afflicted', { value: { formula: '5', damageType: 'vital' } });
    const g = globalThis as any;
    g.__cesTurn = Hooks.on(`${id}.turn`, (turn: any) => {
      if (turn.step !== 'turnEnd') return;
      const ended = fromUuidSync(turn.actor);
      g.__ces.log.push(
        `fin de tour ${ended.name} unconscious=${ended.statuses.has('unconscious')}`,
      );
    });
  }, names);
  await taken(gm.page);
  try {
    await combat.activate(gm.page, ALLY);
    const log = await taken(gm.page);
    expect(log).toContain(`rule afflicted.turnEnd done ${HERO}`);
    expect(log).toContain(`rule health.zero done ${HERO}`);
    expect(log.slice(-3)).toEqual([
      `turn turnEnd 1 ${HERO}`,
      `fin de tour ${HERO} unconscious=true`,
      `turn turnStart 1 ${ALLY}`,
    ]);
    expect((await read(gm.page)).health).toBe(0);
  } finally {
    await gm.page.evaluate(
      (id) => Hooks.off(`${id}.turn`, (globalThis as any).__cesTurn),
      MODULE_ID,
    );
  }
});

const makeBoss = (page: Page) =>
  page.evaluate(async ({ id, adversary }) => {
    const actor = game.actors.getName(adversary);
    await actor.update({ 'system.role': 'boss' });
    await actor.update({ 'system.resources.hea.max': { useOverride: true, override: 30 } });
    await actor.update({ 'system.resources.hea.value': 30 });
    await game.modules
      .get(id)
      .api.states.apply(actor, 'afflicted', { value: { formula: '2', damageType: 'vital' } });
  }, names);

test('système seul, boss : ses deux tours ne se distinguent pas, Afflicted agit à la fin du tour vu', async ({
  gm,
  player,
}) => {
  await makeBoss(gm.page);
  await automate(gm.page, 'auto');
  const combat = await seat(gm.page, player.page);
  await expect(gm.page.locator('#combat li.combatant').filter({ hasText: FOE })).toHaveCount(2);
  await combat.start();
  await record(gm.page);

  await combat.activate(gm.page, FOE, 0);
  await combat.activate(gm.page, FOE, 1);
  await combat.activate(player.page, HERO);
  // Le système 3.1.2 écrit le même drapeau pour les deux tours : le second clic ne change rien, un seul tour est vu.
  expect(await taken(gm.page)).toEqual([
    `turn turnStart 1 ${FOE}`,
    `rule afflicted.turnEnd done ${FOE}`,
    `turn turnEnd 1 ${FOE}`,
    `turn turnStart 1 ${HERO}`,
  ]);
  expect((await read(gm.page, FOE)).health).toBe(28);
});

/**
 * La release d'Advanced Encounters du banc applique encore elle-même ces règles : elles y sont coupées le temps de
 * l'essai, comme dans sa version qui exigera le socle. Rend de quoi remettre ses réglages.
 */
async function silenceEncounters(page: Page) {
  const keys = ['afflictedDamage', 'conditionsApplyToActions', 'empoweredRefillInvestiture'];
  const set = (values: (readonly [string, boolean])[]) =>
    page.evaluate(
      async ([scope, values]) => {
        for (const [key, value] of values) await game.settings.set(scope, key, value);
      },
      [ENCOUNTERS, values] as const,
    );
  const before = await page.evaluate(
    ([scope, keys]) => keys.map((key) => [key, game.settings.get(scope, key) as boolean] as const),
    [ENCOUNTERS, keys] as const,
  );
  await set(keys.map((key) => [key, false] as const));
  return () => set(before);
}

test(
  'en auto, Advanced Encounters : chaque fin de tour est réglée avant le début du suivant',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const restore = await silenceEncounters(gm.page);
    try {
      await prepare(gm.page);
      await automate(gm.page, 'auto');
      const before = await read(gm.page);
      const combat = await seat(gm.page, player.page);
      await record(gm.page);

      await combat.start();
      expect(await taken(gm.page)).toEqual([
        `rule empowered.refill done ${HERO}`,
        'turn combatStart 1',
        'turn roundStart 1',
      ]);

      await combat.activate(player.page, HERO);
      expect(await taken(gm.page)).toEqual([`turn turnStart 1 ${HERO}`]);
      expect((await read(gm.page)).surprised).toBe(true);

      // Le joueur finit son tour : Surprised finit, Afflicted fait ses dégâts, puis la fin du tour est annoncée.
      await combat.endTurn(player.page);
      expect(await taken(gm.page)).toEqual([
        `state surprised removed surprised.turnEnd ${HERO}`,
        `rule surprised.turnEnd done ${HERO}`,
        `rule afflicted.turnEnd done ${HERO}`,
        `turn turnEnd 1 ${HERO}`,
      ]);
      const after = await read(gm.page);
      expect(after.surprised).toBe(false);
      expect(after.messages).toEqual(['action', 'taken']);
      expect(after.ours).toBe(0);
      expect(after.health).toBeLessThan(before.health);
      expect(await read(player.page)).toEqual(after);

      // Un tour pris sans finir le précédent : sa fin, puis le début du suivant. Le malus de vitesse du personnage
      // n'est pas touché par le tour des autres.
      await combat.activate(gm.page, FOE);
      await slowDown(gm.page);
      await expect.poll(async () => (await read(player.page)).speed).toBe(before.speed - 5);
      await combat.activate(gm.page, ALLY);
      expect(await taken(gm.page)).toEqual([
        `turn turnStart 1 ${FOE}`,
        `turn turnEnd 1 ${FOE}`,
        `turn turnStart 1 ${ALLY}`,
      ]);
      expect((await read(gm.page)).speed).toBe(before.speed - 5);

      // Round suivant, un tour en cours : la fin du tour, puis celle du round.
      await combat.nextRound();
      expect(await taken(gm.page)).toEqual([
        `turn turnEnd 1 ${ALLY}`,
        'turn roundEnd 1',
        'turn roundStart 2',
      ]);

      // Le malus finit au début du tour du personnage, une seule fois : Foundry 14 ne l'a pas fini de son côté.
      await gm.page.evaluate(() => {
        const g = globalThis as any;
        g.__cesEnded = 0;
        const count = (effect: any) => {
          if (effect.name === 'Relevé') g.__cesEnded++;
        };
        g.__cesHooks = [
          ['updateActiveEffect', Hooks.on('updateActiveEffect', count)],
          ['deleteActiveEffect', Hooks.on('deleteActiveEffect', count)],
        ];
      });
      await combat.activate(player.page, HERO);
      expect(await taken(gm.page)).toEqual([`turn turnStart 2 ${HERO}`]);
      expect((await read(player.page)).speed).toBe(before.speed);

      // Fin de rencontre, un tour en cours : ce tour finit d'abord.
      await combat.end();
      expect(await taken(gm.page)).toEqual([
        `rule afflicted.turnEnd done ${HERO}`,
        `turn turnEnd 2 ${HERO}`,
        'turn combatEnd 2',
      ]);
      expect(await gm.page.evaluate(() => (globalThis as any).__cesEnded)).toBe(1);
    } finally {
      await gm.page.evaluate(() => {
        for (const [hook, id] of (globalThis as any).__cesHooks ?? []) Hooks.off(hook, id);
      });
      await restore();
    }
  },
);

test(
  'Advanced Encounters, boss : Afflicted agit à la fin du tour choisi, lent par défaut',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const restore = await silenceEncounters(gm.page);
    try {
      await makeBoss(gm.page);
      await automate(gm.page, 'auto');
      const combat = await seat(gm.page, player.page);
      // Deux combattants liés : le tour rapide, puis le tour lent.
      await expect(gm.page.locator('#combat li.combatant').filter({ hasText: FOE })).toHaveCount(2);
      await combat.start();
      await record(gm.page);
      const health = async () => (await read(gm.page, FOE)).health;

      // Le MJ n'a pas de bouton de fin de tour : un tour finit quand il prend le suivant.
      await combat.activate(gm.page, FOE, 0);
      await combat.activate(gm.page, FOE, 1);
      expect(await taken(gm.page)).toEqual([
        `turn turnStart 1 ${FOE} fast`,
        `turn turnEnd 1 ${FOE} fast`,
        `turn turnStart 1 ${FOE} slow`,
      ]);
      expect(await health()).toBe(30);

      await combat.activate(player.page, HERO);
      expect(await taken(gm.page)).toEqual([
        `rule afflicted.turnEnd done ${FOE}`,
        `turn turnEnd 1 ${FOE} slow`,
        `turn turnStart 1 ${HERO}`,
      ]);
      expect(await health()).toBe(28);

      await gm.page.evaluate(
        (id) => game.settings.set(id, 'afflictedBossTurns', 'both'),
        MODULE_ID,
      );
      await combat.nextRound();
      await combat.activate(gm.page, FOE, 0);
      await combat.activate(gm.page, FOE, 1);
      expect(await health()).toBe(26);
      await combat.activate(player.page, HERO);
      expect(await health()).toBe(24);
    } finally {
      await restore();
    }
  },
);

test('en manuel, une règle annoncée se joue par `rules.run`, depuis le joueur aussi ; `turns.signal` ne compte qu’une fois', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  const combat = await seat(gm.page, player.page);
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    g.__cesDue = [];
    g.__cesDueHook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.phase === 'due') g.__cesDue.push(event.request);
    });
  }, MODULE_ID);
  try {
    await combat.start();
    await combat.activate(player.page, HERO);
    await combat.activate(gm.page, FOE);
    const due = await gm.page.evaluate(() => (globalThis as any).__cesDue as any[]);
    const request = due.find(({ rule }) => rule === 'surprised.turnEnd');
    expect(request).toBeTruthy();
    expect((await read(gm.page)).surprised).toBe(true);

    // Le clic d'une carte, plus tard : le joueur demande, le MJ actif écrit et annonce.
    await record(gm.page);
    const run = (page: Page) =>
      page.evaluate(
        async ([id, request]) => {
          const event = await game.modules.get(id).api.rules.run(request);
          return event && [event.phase, event.mode, event.changes.length, event.undo.length];
        },
        [MODULE_ID, request] as const,
      );
    expect(await run(player.page)).toEqual(['done', 'manual', 1, 1]);
    expect((await read(player.page)).surprised).toBe(false);
    expect(await taken(gm.page)).toEqual([
      `state surprised removed surprised.turnEnd ${HERO}`,
      `rule surprised.turnEnd done ${HERO}`,
    ]);
    // Déjà fait : plus rien à jouer, aucune annonce.
    expect(await run(player.page)).toBeNull();
    expect(await taken(gm.page)).toEqual([]);

    // Un module qui mène les tours à sa façon signale une étape ; la même, signalée deux fois, ne compte qu'une fois.
    const signal = () =>
      player.page.evaluate(
        async ([id, combatant]) => {
          const { turns } = game.modules.get(id).api;
          const event = {
            step: 'turnEnd',
            combat: game.combat.id,
            round: 7,
            combatant,
            speed: null,
          };
          await turns.signal(event);
          await turns.settled();
        },
        [MODULE_ID, combat.ids[2]] as const,
      );
    await signal();
    await signal();
    expect(await taken(gm.page)).toEqual([`turn turnEnd 7 ${ALLY}`]);
  } finally {
    await gm.page.evaluate(
      (id) => Hooks.off(`${id}.rule`, (globalThis as any).__cesDueHook),
      MODULE_ID,
    );
  }
});
