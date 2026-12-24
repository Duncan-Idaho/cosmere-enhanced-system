// Les tours : la fin d'un tour est réglée avant le début du suivant ; règles de tour en manuel et en auto ; avec le
// système seul et avec Advanced Encounters, boss à deux tours compris. Gestes à la souris dans le suivi de combat.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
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
