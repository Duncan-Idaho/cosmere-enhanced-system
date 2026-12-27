// Surprised : la durée écrite dans le talent l'emporte sur la fin générale (#73). Les deux talents de la liste intégrée
// sont joués par des actions fictives qui portent les mêmes données.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { MODULE_ID } from './world';

const V14 = process.env.E2E_GENERATION === '14';

/** Jusqu'à la fin du prochain tour de l'attaquant, et jusqu'au début de ce tour. */
const UNTIL_END = {
  on: 'graze',
  duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
};
const UNTIL_START = { on: 'hit', duration: { value: null, expiry: 'turnStart' } };

test.afterEach(async ({ gm }) => stopRecording(gm.page));

const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(([id, mode]) => game.settings.set(id, 'automation', { default: mode, rules: {} }), [
    MODULE_ID,
    mode,
  ] as const);

/** L'adversaire utilise l'action sur le personnage ; le clic de la carte (« touché ») joue ce qui est annoncé. */
const strike = (page: Page, applies: object) =>
  page.evaluate(
    async ({ id, foe, hero, applies }) => {
      const actor = game.actors.getName(foe);
      const [item] = await actor.createEmbeddedDocuments('Item', [
        {
          name: 'Frappe d’essai',
          type: 'action',
          system: { id: 'ces-banc-frappe', activation: { type: 'utility' } },
          flags: {
            [id]: {
              action: {
                applies: [{ status: 'surprised', target: 'targets', turnOf: 'origin', ...applies }],
              },
            },
          },
        },
      ]);
      const target = game.actors.getName(hero);
      const event = await game.modules.get(id).api.rules.run({
        rule: 'action.use',
        actor: actor.uuid,
        data: { item: item.uuid, targets: [target.uuid] },
      });
      if (!event) throw new Error('rien n’a été posé');
    },
    { id: MODULE_ID, foe: FOE, hero: HERO, applies },
  );

const byHand = (page: Page) =>
  page.evaluate(
    ([id, hero]) => game.modules.get(id).api.states.apply(game.actors.getName(hero), 'surprised'),
    [MODULE_ID, HERO] as const,
  );

/** Combien d'effets Surprised, et l'état est-il affiché ? */
const surprised = (page: Page) =>
  page.evaluate((hero) => {
    const actor = game.actors.getName(hero);
    const count = actor.effects.filter((effect: any) => effect.statuses.has('surprised')).length;
    if (actor.statuses.has('surprised') !== count > 0) throw new Error('état mal affiché');
    return count as number;
  }, HERO);

const about = (log: string[]) => log.filter((line) => line.includes('surprised'));
const GENERAL = [
  `state surprised removed surprised.turnEnd ${HERO}`,
  `rule surprised.turnEnd done ${HERO}`,
];
const DURATION = [`state surprised removed duration ${HERO}`];

/** Posé au tour de l'adversaire, round 1 ; le personnage joue ensuite, puis l'adversaire au round 2. */
async function untilEnd(gm: Page, player: Page) {
  await automate(gm, 'auto');
  const combat = await seat(gm, player);
  await combat.start();
  await combat.activate(gm, FOE);
  await strike(gm, UNTIL_END);
  await byHand(gm);
  expect(await surprised(gm)).toBe(2);
  await record(gm);
  await combat.activate(player, HERO);
  await combat.activate(gm, ALLY);
  const first = about(await taken(gm));
  if (!V14) {
    // Une durée comptée n'y finit pas seule (#24) : la fin générale vaut pour les deux.
    expect(first).toEqual([GENERAL[0], GENERAL[0], GENERAL[1]]);
    expect(await surprised(player)).toBe(0);
    return;
  }
  expect(first).toEqual(GENERAL);
  expect(await surprised(player)).toBe(1);
  await combat.nextRound();
  await combat.activate(gm, FOE);
  // Touché de nouveau pendant ce tour : la nouvelle fin est au round suivant, l'ancienne à la fin de ce tour.
  await strike(gm, UNTIL_END);
  expect(await surprised(gm)).toBe(2);
  await taken(gm);
  await combat.activate(player, HERO);
  expect(about(await taken(gm))).toEqual(DURATION);
  await combat.nextRound();
  expect(await surprised(gm)).toBe(1);
  await combat.activate(gm, FOE);
  expect(await surprised(gm)).toBe(1);
  await combat.activate(gm, ALLY);
  expect(about(await taken(gm))).toEqual(DURATION);
  expect(await surprised(player)).toBe(0);
}

async function untilStart(gm: Page, player: Page) {
  await automate(gm, 'auto');
  const combat = await seat(gm, player);
  await combat.start();
  await combat.activate(gm, FOE);
  await strike(gm, UNTIL_START);
  await record(gm);
  await combat.activate(player, HERO);
  await combat.activate(gm, ALLY);
  expect(about(await taken(gm))).toEqual([]);
  await combat.nextRound();
  expect(await surprised(player)).toBe(1);
  await combat.activate(gm, FOE);
  expect(about(await taken(gm))).toEqual(DURATION);
  expect(await surprised(player)).toBe(0);
}

test('système seul : jusqu’à la fin du prochain tour de l’attaquant', async ({ gm, player }) => {
  await untilEnd(gm.page, player.page);
});

test(
  'Advanced Encounters : jusqu’à la fin du prochain tour de l’attaquant',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await untilEnd(gm.page, player.page);
  },
);

test('système seul : jusqu’au début du prochain tour de l’attaquant', async ({ gm, player }) => {
  await untilStart(gm.page, player.page);
});

test(
  'Advanced Encounters : jusqu’au début du prochain tour de l’attaquant',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await untilStart(gm.page, player.page);
  },
);

test('l’attaquant ne joue plus : l’état ne reste pas pour toujours', async ({ gm, player }) => {
  await automate(gm.page, 'auto');
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(gm.page, FOE);
  await strike(gm.page, UNTIL_START);
  for (let round = 1; round <= 3; round++) {
    await combat.activate(player.page, HERO);
    await combat.activate(gm.page, ALLY);
    if (round < 3) await combat.nextRound();
  }
  expect(await surprised(gm.page)).toBe(0);
});

test('en manuel, le rappel ne parle que du Surprised qui finit avec ce tour', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'manual');
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(gm.page, FOE);
  await strike(gm.page, UNTIL_START);
  const reminders = () =>
    gm.page.evaluate(() => ((globalThis as any).__cesDue.splice(0) ?? []) as any[]);
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    g.__cesDue = [];
    g.__cesDueHook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.request.rule !== 'surprised.turnEnd') return;
      g.__cesDue.push({ phase: event.phase, label: event.label, request: event.request });
    });
  }, MODULE_ID);
  try {
    // Le talent seul : aucun rappel de la fin générale.
    await combat.activate(player.page, HERO);
    await combat.activate(gm.page, ALLY);
    expect(await reminders()).toEqual([]);
    // Il finit à sa durée, sans clic.
    await combat.nextRound();
    await combat.activate(gm.page, FOE);
    expect(await surprised(gm.page)).toBe(0);

    // Les deux : le rappel vise celui qui finit, et dit que l'autre dure.
    await strike(gm.page, UNTIL_START);
    await byHand(gm.page);
    await combat.activate(player.page, HERO);
    await combat.activate(gm.page, ALLY);
    const [due, ...rest] = await reminders();
    expect(rest).toEqual([]);
    expect(due.request.data.effects).toHaveLength(1);
    const text = (key: string) =>
      gm.page.evaluate(
        ([key, actor]) =>
          game.i18n.format(`CES.Rules.surprised.turnEnd.${key}`, { actor }) as string,
        [key, HERO] as const,
      );
    expect(due).toMatchObject({ phase: 'due', label: await text('DuePartial') });
    await gm.page.evaluate(([id, request]) => game.modules.get(id).api.rules.run(request), [
      MODULE_ID,
      due.request,
    ] as const);
    expect(await reminders()).toMatchObject([{ phase: 'done', label: await text('DonePartial') }]);
    expect(await surprised(player.page)).toBe(1);
  } finally {
    await gm.page.evaluate((id) => {
      const g = globalThis as any;
      Hooks.off(`${id}.rule`, g.__cesDueHook);
      delete g.__cesDue;
      delete g.__cesDueHook;
    }, MODULE_ID);
  }
});
