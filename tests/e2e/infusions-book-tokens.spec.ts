// Les jetons créés avec les vraies actions et les vrais talents du Handbook (issue #127), puis tout coupé : les actions qui
// infusent se jouent comme sans le module. En Foundry 13 et 14.
import type { Page } from '@playwright/test';
import { ALLY, HERO, seat } from './combat';
import { click, compose, dialog, icons, infusions, made, previewing, tidy } from './created';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import {
  BOOK,
  type BookItem,
  give,
  notified,
  restoreNotifications,
  spyNotifications,
  traces,
  use,
} from './handbook';
import { answer, automate, invest, invested, windowOf } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const tagged = { tag: '@handbook' };
const ELSEWHERE = 'Ailleurs (essai)';

test.beforeEach(({ gm, player }) => tidy(gm, player));
test.afterEach(({ gm, player }) => tidy(gm, player));

async function prepare(
  gm: Page,
  player: Page,
  items: readonly BookItem[],
  ranks: Record<string, number>,
) {
  await automate(gm, 'auto');
  await give(gm, HERO, items, ranks);
  await invest(gm, 5);
  await settled(gm, player);
}

/** Le joueur utilise l'action du livre, qui ne demande aucun test, et attend la fenêtre du jeton. */
async function cast(gm: Page, player: Page, action: string, points = 2) {
  await use(player, [gm], { action, points, targets: [] });
  await expect(dialog(player)).toHaveCount(1);
}

/** Lance l'action, garde le nom proposé, pose un jeton. */
async function create(gm: Page, player: Page, action: string, points = 2) {
  await cast(gm, player, action, points);
  await compose(player, { name: 'Créature (essai)' });
  await click(player, 1050, 350);
  await expect.poll(() => made(gm)).toHaveLength(1);
  await settled(gm, player);
}

const modifier = (page: Page, skill: string) =>
  page.evaluate(
    ([name, skill]) => {
      const { mod } = game.actors.getName(name).system.skills[skill!];
      return (mod.value ?? mod) as number;
    },
    [HERO, skill] as const,
  );

const points = async (page: Page) =>
  (await infusions(page, HERO)).map(({ points }: { points: number | null }) => points);

const CASES = [
  ['Illumination', ['ill'], { ill: 2 }, BOOK.illumination, null],
  [
    'Physical Illusion',
    ['ill', 'physicalIllusion'],
    { ill: 2, trs: 3 },
    BOOK.physicalIllusion,
    'trs',
  ],
  ['Fine Control', ['tsn', 'fineControl'], { tsn: 2 }, BOOK.fineControl, 'tsn'],
] as const;

for (const [title, items, ranks, action, solid] of CASES) {
  test(
    `${title} du livre, par un joueur : fenêtre, jeton, investiture, santé et défenses`,
    tagged,
    async ({ gm, player }) => {
      await prepare(gm.page, player.page, items, ranks);
      await create(gm.page, player.page, action);
      const health = solid ? 5 * (ranks as Record<string, number>)[solid]! : 0;
      const defense = solid ? 10 + (await modifier(gm.page, solid)) : 0;
      for (const page of [gm.page, player.page]) {
        await expect
          .poll(() => made(page))
          .toMatchObject([
            {
              name: 'Créature (essai)',
              health,
              max: health,
              defenses: [defense, defense, defense],
              tokens: [{ x: 1000, y: 300 }],
            },
          ]);
        await expect.poll(() => icons(page)).toEqual([1]);
      }
      expect(await infusions(gm.page, HERO)).toMatchObject([
        { points: 2, target: 'character', madeCarrier: true },
      ]);
      expect(await invested(gm.page)).toBe(3);
    },
  );
}

test(
  'Multiplicative Lightweaving : autant de jetons en plus que de rangs ; sans le talent, un seul',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['ill'], { ill: 2 });
    await cast(gm.page, player.page, BOOK.illumination, 1);
    await expect(dialog(player.page).locator('[name="count"]')).toHaveCount(0);
    await dialog(player.page).locator('[data-action="cancel"]').click();
    await expect.poll(() => invested(gm.page)).toBe(5);

    await give(gm.page, HERO, ['multiplicative']);
    await settled(gm.page, player.page);
    await cast(gm.page, player.page, BOOK.illumination);
    await expect(dialog(player.page).locator('[name="count"]')).toHaveAttribute('max', '3');
    await compose(player.page, { count: '4' });
    for (const x of [950, 1050, 1150]) await click(player.page, x, 350);
    await expect.poll(() => made(gm.page)).toHaveLength(3);
    await settled(gm.page, player.page);
    expect(await previewing(player.page)).toBe(false);
    expect(await infusions(gm.page, HERO)).toHaveLength(3);
    expect(await invested(gm.page)).toBe(3);
  },
);

type Combat = Awaited<ReturnType<typeof seat>>;

async function started(gm: Page, player: Page) {
  const combat = await seat(gm, player);
  await combat.start();
  await combat.activate(player, HERO);
  return combat;
}

/** Le tour suivant de l'auteur, sans rien remettre. */
async function nextTurn(player: Page, combat: Combat) {
  await combat.nextRound();
  await combat.activate(player, HERO);
  if (await windowOf(player).count()) await answer(player, combat);
}

test(
  'Extended Tension sur Fine Control : 3 rangs et 2 points, six rounds, puis le jeton part',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['tsn', 'fineControl', 'extendedTension'], { tsn: 3 });
    const combat = await started(gm.page, player.page);
    await create(gm.page, player.page, BOOK.fineControl);
    const seen: unknown[] = [];
    for (let round = 1; round <= 6; round += 1) {
      await nextTurn(player.page, combat);
      seen.push(await points(gm.page));
    }
    expect(seen).toEqual([[2], [2], [1], [1], [1], []]);
    await expect.poll(() => made(gm.page)).toEqual([]);
    await expect.poll(() => made(player.page)).toEqual([]);
  },
);

test(
  'faute de points au tour de l’auteur, le jeton et son personnage partent',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['ill'], { ill: 1 });
    const combat = await started(gm.page, player.page);
    await create(gm.page, player.page, BOOK.illumination, 1);
    const actors = await gm.page.evaluate(() => game.actors.size as number);
    await nextTurn(player.page, combat);
    await expect.poll(() => made(player.page)).toEqual([]);
    expect(await infusions(gm.page, HERO)).toEqual([]);
    expect(await gm.page.evaluate(() => game.actors.size as number)).toBe(actors - 1);
    expect(await gm.page.evaluate(() => game.scenes.active.tokens.size as number)).toBe(3);
  },
);

test('Endless Illusions : la dépense est demandée, pas jouée', tagged, async ({ gm, player }) => {
  await prepare(gm.page, player.page, ['ill', 'endlessIllusions'], { ill: 1 });
  const combat = await started(gm.page, player.page);
  await create(gm.page, player.page, BOOK.illumination);
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    g.__asks = [];
    g.__asksHook = Hooks.on(`${id}.rule`, ({ rule, phase, request }: any) => {
      if (rule === 'infusion.upkeep' && phase === 'due' && request.data.ask) {
        g.__asks.push(request);
      }
    });
  }, MODULE_ID);
  try {
    await nextTurn(player.page, combat);
    await expect.poll(() => gm.page.evaluate(() => (globalThis as any).__asks.length)).toBe(1);
    expect(await points(gm.page)).toEqual([2]);
    expect(await made(gm.page)).toHaveLength(1);
    const request = await gm.page.evaluate(() => (globalThis as any).__asks[0]);
    await player.page.evaluate(([id, request]) => game.modules.get(id).api.rules.run(request), [
      MODULE_ID,
      request,
    ] as const);
    await expect.poll(() => points(gm.page)).toEqual([1]);
  } finally {
    await gm.page.evaluate((id) => {
      const g = globalThis as any;
      Hooks.off(`${id}.rule`, g.__asksHook);
      delete g.__asks;
      delete g.__asksHook;
    }, MODULE_ID);
  }
});

/** Un passage de la scène d'essai vers une autre : le comportement « téléporter un jeton » de Foundry. */
const passage = (gm: Page) =>
  gm.evaluate(async (name) => {
    const here = game.scenes.active;
    const there = await Scene.create({ name, width: 2000, height: 1500, padding: 0 });
    const square = (x: number, y: number) => ({
      type: 'rectangle',
      x,
      y,
      width: 100,
      height: 100,
    });
    const [exit] = await there.createEmbeddedDocuments('Region', [
      { name: 'Arrivée (essai)', shapes: [square(500, 500)] },
    ]);
    await here.createEmbeddedDocuments('Region', [
      {
        name: 'Départ (essai)',
        shapes: [square(1200, 300)],
        behaviors: [
          {
            type: 'teleportToken',
            system: { destination: exit.uuid, destinations: [exit.uuid], choice: false },
          },
        ],
      },
    ]);
  }, ELSEWHERE);

const screen = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const point = canvas.stage.toGlobal({ x, y });
      const box = canvas.app.view.getBoundingClientRect();
      return { x: box.left + point.x, y: box.top + point.y };
    },
    [x, y] as const,
  );

test(
  'le MJ passe un jeton créé sur une autre scène : il garde son infusion, sans copie',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['ill'], { ill: 1 });
    await create(gm.page, player.page, BOOK.illumination);
    await passage(gm.page);
    await settled(gm.page, player.page);
    try {
      // Le MJ glisse le jeton dans le passage.
      const from = await screen(gm.page, 1050, 350);
      const to = await screen(gm.page, 1250, 350);
      await gm.page.mouse.move(from.x, from.y);
      await gm.page.mouse.down();
      await gm.page.mouse.move(to.x, to.y, { steps: 10 });
      await gm.page.mouse.up();
      await expect.poll(() => made(gm.page)).toMatchObject([{ tokens: [{ scene: ELSEWHERE }] }]);
      // Le socle laisse 1,5 s au jeton qui passe avant de juger d'une copie : rien ne doit partir après.
      await gm.page.waitForTimeout(2500);
      await settled(gm.page, player.page);
      const [after] = await made(gm.page);
      expect(after.tokens).toHaveLength(1);
      expect(await made(gm.page)).toHaveLength(1);
      expect(await infusions(gm.page, HERO)).toMatchObject([{ points: 2, madeCarrier: true }]);
      // Copié puis collé d'une scène à l'autre sans que l'original parte, c'est une copie : elle part.
      await gm.page.evaluate(
        async ([here, there]) => {
          const [token] = game.scenes.getName(there).tokens.contents;
          await game.scenes.getName(here).createEmbeddedDocuments('Token', [token.toObject()]);
        },
        [WORLD.scene, ELSEWHERE] as const,
      );
      await expect.poll(() => made(gm.page)).toMatchObject([{ tokens: [{ scene: ELSEWHERE }] }]);
      await expect.poll(async () => (await made(gm.page))[0]?.tokens.length).toBe(1);

      await gm.page.evaluate((name) => game.scenes.getName(name).activate(), ELSEWHERE);
      for (const { page } of [gm, player]) {
        await page.waitForFunction(
          (name) => canvas.ready && canvas.scene?.name === name,
          ELSEWHERE,
        );
        await expect.poll(() => icons(page)).toEqual([1]);
      }
      // Sa fin l'emporte là où il est.
      const [{ id }] = (await infusions(gm.page, HERO)) as [{ id: string }];
      await gm.page.evaluate(([module, id]) => game.modules.get(module).api.infusions.end(id), [
        MODULE_ID,
        id,
      ] as const);
      await expect.poll(() => made(gm.page)).toEqual([]);
      await settled(gm.page, player.page);
    } finally {
      await gm.page.evaluate(async (name) => {
        const scene = game.scenes.getName(name);
        const ids = scene.regions.map((region: any) => region.id);
        if (ids.length) await scene.deleteEmbeddedDocuments('Region', ids);
      }, WORLD.scene);
    }
  },
);

/** Ce que le socle pourrait laisser derrière une action, vu du MJ. */
const world = (gm: Page) =>
  gm.evaluate((id) => {
    const actors = game.actors.contents;
    return {
      actors: actors.length,
      effects: actors.map((actor: any) => [
        actor.name,
        actor.effects.size,
        actor.items.reduce((sum: number, item: any) => sum + item.effects.size, 0),
      ]),
      flags: actors.map((actor: any) => actor.flags[id] ?? {}),
      scene: ['tokens', 'tiles', 'regions'].map(
        (key) => (game.scenes.active as any)[key]?.size ?? 0,
      ),
      messages: game.messages.filter((message: any) => message.flags[id]).length,
    };
  }, MODULE_ID);

const windows = (page: Page) =>
  page.locator('.application[class*="ces-"], dialog[class*="ces-"]').count();

/** Les actions générales des sept surges, et les deux à jeton qui viennent d'un talent. */
const PLAYED = [
  ['abrasion', false, false],
  ['adhesion', false, true],
  ['cohesion', true, true],
  ['gravitation', true, true],
  ['illumination', false, false],
  ['progression', false, true],
  ['regrowth', false, true],
  ['tension', true, true],
  ['physicalIllusion', false, false],
  ['fineControl', false, false],
] as const;

test(
  'tout coupé : les actions des sept surges, Physical Illusion et Fine Control, sans rien du socle',
  tagged,
  async ({ gm, player }) => {
    await gm.page.evaluate((id) => game.settings.set(id, 'surgeActions', false), MODULE_ID);
    await automate(gm.page, 'manual');
    const surges = ['abr', 'adh', 'chs', 'grv', 'ill', 'prg', 'tsn'] as const;
    const ranks = { ...Object.fromEntries(surges.map((each) => [each, 2])), trs: 2 };
    await give(gm.page, HERO, [...surges, 'physicalIllusion', 'fineControl'], ranks);
    await invest(gm.page, 5);
    await settled(gm.page, player.page);
    for (const { page } of [gm, player]) await spyNotifications(page);
    try {
      for (const [name, roll, aimed] of PLAYED) {
        await invest(gm.page, 5);
        await settled(gm.page, player.page);
        const before = await world(gm.page);
        await use(player.page, [gm.page], {
          action: BOOK[name],
          points: 1,
          targets: aimed ? [ALLY] : [],
          roll,
        });
        expect(await invested(gm.page), name).toBe(4);
        expect(await world(gm.page), name).toEqual(before);
        expect(await traces(gm.page), name).toEqual({});
        expect(await infusions(gm.page, HERO), name).toEqual([]);
        for (const { page } of [gm, player]) {
          expect(await windows(page), name).toBe(0);
          expect(await previewing(page), name).toBe(false);
          expect(await notified(page), name).toEqual([]);
        }
      }
    } finally {
      for (const { page } of [gm, player]) await restoreNotifications(page);
    }
  },
);
