// L'illusion simple (docs/api.md, § 11, issue #97) : une tuile que l'auteur choisit et place à la souris, qui part avec
// l'infusion, et que rien ne trahit aux joueurs. En Foundry 13 et 14. Action fictive ; une compétence de base tient lieu de
// surge.
import type { Page } from '@playwright/test';
import { FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { answer, automate, windowOf } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const ID = 'essai-illusion';
const NAME = 'Illusion simple (essai)';
const steps = [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }];
const ILLUSION = {
  name: NAME,
  type: 'action',
  system: {
    id: ID,
    activation: {
      type: 'utility',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'inv',
          value: { min: 1, max: 5, actual: 2 },
          matchDocument: { steps },
        },
      ],
    },
  },
  flags: {
    [MODULE_ID]: {
      action: {
        infuses: {
          surge: 'ath',
          into: ['location'],
          upkeep: { every: 10, units: 'minutes' },
          tile: {},
        },
      },
    },
  },
};

/** Le milieu de l'image ; à 5 pieds de côté, son coin est à 1000, 300. */
const CENTER = { x: 1050, y: 350 };

/** L'action et l'investiture, au rang 3 de la surge d'essai : 10 pieds au plus. */
const give = (gm: Page, author: string) =>
  gm.evaluate(
    async ([name, item]) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.skills.ath.rank': 3 });
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': 5 });
      await actor.createEmbeddedDocuments('Item', [item]);
    },
    [author, ILLUSION] as const,
  );

async function use(page: Page, author: string, action = ID, points = 2) {
  await page.evaluate(
    ([name, id]) => {
      for (const token of [...game.user.targets]) token.setTarget(false);
      const actor = game.actors.getName(name);
      void actor.useItem(actor.items.find((each: any) => each.system.id === id));
    },
    [author, action] as const,
  );
  const consume = page.locator('.item-consume');
  await consume.locator('input[type="number"]').fill(String(points));
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
}

const dialog = (page: Page) => page.locator('.ces-picture-window');

/** Choisit un objet dans la fenêtre, à la souris. */
async function choose(page: Page, label: string, width?: string) {
  await dialog(page).locator(`label:has([aria-label="${label}"]) img`).click();
  if (width) await dialog(page).locator('[name="width"]').fill(width);
  await dialog(page).locator('[data-action="ok"]').click();
  await expect(dialog(page)).toHaveCount(0);
}

const onScreen = (page: Page, { x, y }: { x: number; y: number }) =>
  page.evaluate(
    ([x, y]) => {
      const point = canvas.stage.toGlobal({ x, y });
      const box = canvas.app.view.getBoundingClientRect();
      return { x: box.left + point.x, y: box.top + point.y };
    },
    [x, y] as const,
  );

/** L'aperçu suit la souris : un clic pose l'image. */
async function click(page: Page, point: { x: number; y: number }) {
  await expect.poll(() => previewing(page)).toBe(true);
  const { x, y } = await onScreen(page, point);
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.click(x, y);
  expect(await previewing(page)).toBe(false);
}

const previewing = (page: Page) =>
  page.evaluate(() =>
    canvas.interface.children.some(
      (child: any) => child.constructor === (globalThis as any).PIXI.Sprite,
    ),
  );

/** Les tuiles, telles que cette page les a ; en pixels, depuis le coin haut gauche dans les deux générations. */
const tiles = (page: Page) =>
  page.evaluate(
    (id) =>
      game.scenes.contents.flatMap((scene: any) =>
        scene.tiles.contents.map((tile: any) => {
          const middle = game.release.generation >= 14 ? 0.5 : 0;
          return {
            scene: scene.name as string,
            src: tile.texture.src as string,
            name: (tile.name ?? '') as string,
            hidden: tile.hidden as boolean,
            linked: !!tile.flags[id]?.infusion,
            x: tile.x - middle * tile.width,
            y: tile.y - middle * tile.height,
            width: tile.width as number,
            height: tile.height as number,
          };
        }),
      ),
    MODULE_ID,
  );

const infusions = (page: Page, author: string) =>
  page.evaluate(
    ([id, name]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ id, points, target, location, tile, upkeep }: any) => ({
          id: id as string,
          points,
          target,
          location,
          upkeep,
          tile: !!tile && !!fromUuidSync(tile),
        })),
    [MODULE_ID, author] as const,
  );

/** La tuile se voit-elle sur le canevas de cette page ? */
const drawn = (page: Page) =>
  page.evaluate(() =>
    canvas.tiles.placeables.map((tile: any) => !!tile.mesh?.visible && tile.mesh.alpha === 1),
  );

const end = async (page: Page, author: string) => {
  const [{ id }] = (await infusions(page, author)) as [{ id: string }];
  await page.evaluate(([module, id]) => game.modules.get(module).api.infusions.end(id), [
    MODULE_ID,
    id,
  ] as const);
};

/** Pose une caisse de 5 pieds. */
async function crate(gm: Page, page: Page, author = HERO) {
  await automate(gm, 'auto');
  await give(gm, author);
  await settled(gm, page);
  await use(page, author);
  await choose(page, 'Crate');
  await click(page, CENTER);
  await expect.poll(() => infusions(gm, author)).toMatchObject([{ points: 2, tile: true }]);
}

async function tidy(gm: { page: Page }, player: { page: Page }) {
  for (const { page } of [gm, player]) {
    if (await dialog(page).count()) await dialog(page).locator('[data-action="cancel"]').click();
    if (await previewing(page)) await page.keyboard.press('Escape');
  }
  await gm.page.evaluate(async (name) => {
    for (const scene of game.scenes.contents) {
      if (scene.name !== name) await scene.delete();
      else {
        if (!scene.active) await scene.activate();
        const ids = scene.tiles.map((tile: any) => tile.id);
        if (ids.length) await scene.deleteEmbeddedDocuments('Tile', ids);
      }
    }
  }, WORLD.scene);
  for (const { page } of [gm, player]) {
    await page.waitForFunction((name) => canvas.ready && canvas.scene?.name === name, WORLD.scene);
  }
}

test.beforeEach(({ gm, player }) => tidy(gm, player));
test.afterEach(({ gm, player }) => tidy(gm, player));

test('un joueur pose une caisse illusoire : tous voient une caisse, sans indice ; son arrêt l’emporte', async ({
  gm,
  player,
}) => {
  await crate(gm.page, player.page);
  expect(await infusions(gm.page, HERO)).toMatchObject([
    { target: 'location', location: 'Crate', upkeep: { every: 10, units: 'minutes' } },
  ]);
  for (const page of [gm.page, player.page]) {
    await expect.poll(() => drawn(page)).toEqual([true]);
    const [tile] = await tiles(page);
    expect(tile).toMatchObject({ hidden: false, linked: true });
    expect(tile).toMatchObject({ x: 1000, y: 300, width: 100, height: 100 });
    expect(`${tile!.src} ${tile!.name}`).not.toMatch(/illusi/i);
  }
  await end(player.page, HERO);
  await expect.poll(() => tiles(player.page)).toEqual([]);
  expect(await infusions(gm.page, HERO)).toEqual([]);
});

test('la taille suit les rangs, et le MJ qui supprime la tuile finit l’infusion', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await give(gm.page, HERO);
  await settled(gm.page, player.page);
  await use(player.page, HERO);
  // 40 pieds demandés, 10 au plus au rang 3.
  await choose(player.page, 'Boulder', '40');
  await click(player.page, { x: 1100, y: 350 });
  await expect.poll(() => infusions(gm.page, HERO)).toMatchObject([{ tile: true }]);
  expect(await tiles(gm.page)).toMatchObject([{ x: 1000, y: 300, width: 200, height: 100 }]);

  await gm.page.evaluate(() => game.scenes.active.tiles.contents[0].delete());
  await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
});

test('Échap laisse un lieu dit par son texte ; la fiche place l’image ensuite', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await give(gm.page, HERO);
  await settled(gm.page, player.page);
  await use(player.page, HERO);
  await choose(player.page, 'Barrel');
  await expect.poll(() => previewing(player.page)).toBe(true);
  await player.page.keyboard.press('Escape');
  await expect.poll(() => previewing(player.page)).toBe(false);
  await settled(player.page, gm.page);
  expect(await tiles(gm.page)).toEqual([]);
  expect(await infusions(gm.page, HERO)).toMatchObject([{ points: 2, location: NAME }]);

  await player.page.evaluate((name) => game.actors.getName(name).sheet.render(true), HERO);
  const sheet = player.page.locator('.application.sheet.actor').first();
  await sheet.locator('[data-tab="effects"]').first().click();
  await sheet.locator('.ces-infusion .fa-location-dot').click();
  await choose(player.page, 'Barrel');
  await player.page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);
  await click(player.page, CENTER);
  await expect
    .poll(() => infusions(gm.page, HERO))
    .toMatchObject([{ points: 2, tile: true, location: 'Barrel' }]);
});

test('l’illusion d’un PNJ : le joueur voit la caisse, pas la carte de l’action', async ({
  gm,
  player,
}) => {
  await crate(gm.page, gm.page, FOE);
  await expect.poll(() => drawn(player.page)).toEqual([true]);
  await settled(gm.page, player.page);
  const cards = (page: Page) =>
    page.evaluate(() =>
      game.messages.contents
        .filter((message: any) => message.flags['cosmere-rpg']?.message?.item)
        .map((message: any) => message.visible as boolean),
    );
  expect(await cards(gm.page)).toEqual([true]);
  expect((await cards(player.page)).filter(Boolean)).toEqual([]);
  await end(gm.page, FOE);
  await expect.poll(() => tiles(player.page)).toEqual([]);
});

test('rechargement, copie de la tuile et de la scène, changement de scène : rien en double', async ({
  gm,
  player,
}) => {
  await crate(gm.page, player.page);
  await reload(gm.page);
  await settled(gm.page, player.page);
  expect(await tiles(gm.page)).toMatchObject([{ scene: WORLD.scene, linked: true }]);

  // Copiée seule, puis avec sa scène : la copie part, l'originale reste.
  await gm.page.evaluate(async () => {
    const scene = game.scenes.active;
    await scene.createEmbeddedDocuments('Tile', [scene.tiles.contents[0].toObject()]);
  });
  await expect.poll(async () => (await tiles(gm.page)).length).toBe(1);
  await gm.page.evaluate(async () => {
    const copy = await game.scenes.active.clone({ name: 'Copie (essai)' }, { save: true });
    await copy.activate();
  });
  await expect.poll(async () => (await tiles(gm.page)).length).toBe(1);
  await settled(gm.page, player.page);
  expect(await tiles(gm.page)).toMatchObject([{ scene: WORLD.scene }]);
  expect(await infusions(gm.page, HERO)).toMatchObject([{ points: 2, tile: true }]);

  // Une seconde illusion sur la copie : la suppression de cette scène ne finit qu'elle.
  await player.page.waitForFunction(() => canvas.ready && canvas.scene?.name === 'Copie (essai)');
  await use(player.page, HERO);
  await choose(player.page, 'Bush');
  await click(player.page, CENTER);
  await expect
    .poll(() => infusions(gm.page, HERO))
    .toMatchObject([{ tile: true }, { tile: true, location: 'Bush' }]);
  await gm.page.evaluate(async (name) => {
    await game.scenes.getName(name).activate();
    await game.scenes.getName('Copie (essai)').delete();
  }, WORLD.scene);
  await expect
    .poll(() => infusions(gm.page, HERO))
    .toMatchObject([{ tile: true, location: 'Crate' }]);
  await settled(gm.page, player.page);
  expect(await infusions(gm.page, HERO)).toHaveLength(1);
});

test('cliquer une image de la liste, même déjà cochée, écarte le fichier choisi', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await give(gm.page, FOE);
  await settled(gm.page, player.page);
  await use(gm.page, FOE);
  const file = dialog(gm.page).locator('file-picker input[type="text"]');
  await file.fill('icons/svg/barrel.svg');
  await file.blur();
  // La caisse est cochée d'office.
  await dialog(gm.page).locator('label:has([aria-label="Crate"]) img').click();
  await expect(file).toHaveValue('');
  await dialog(gm.page).locator('[data-action="ok"]').click();
  await expect(dialog(gm.page)).toHaveCount(0);
  await click(gm.page, CENTER);
  await expect
    .poll(() => infusions(gm.page, FOE))
    .toMatchObject([{ tile: true, location: 'Crate' }]);
});

test('qui peut parcourir les fichiers montre l’image de son choix', async ({ gm, player }) => {
  await automate(gm.page, 'auto');
  await give(gm.page, FOE);
  await settled(gm.page, player.page);
  await use(gm.page, FOE);
  await dialog(gm.page).locator('file-picker input[type="text"]').fill('icons/svg/barrel.svg');
  await dialog(gm.page).locator('file-picker input[type="text"]').blur();
  await dialog(gm.page).locator('[data-action="ok"]').click();
  await expect(dialog(gm.page)).toHaveCount(0);
  await click(gm.page, CENTER);
  await expect.poll(() => tiles(player.page)).toMatchObject([{ src: 'icons/svg/barrel.svg' }]);
  await expect
    .poll(() => infusions(gm.page, FOE))
    .toMatchObject([{ tile: true, location: 'barrel' }]);
});

test('l’action du compendium vient avec la surge, part avec le réglage, et montre sa tuile', async ({
  gm,
  player,
}) => {
  const action = (page: Page) =>
    page.evaluate((name) => {
      const items = game.actors.getName(name).items.contents;
      return items.filter(({ system }: any) => system.id === 'ces-illumination-simple-illusion')
        .length as number;
    }, HERO);
  const given = (on: boolean) =>
    gm.page.evaluate(([id, on]) => game.settings.set(id, 'surgeActions', on), [
      MODULE_ID,
      on,
    ] as const);
  await automate(gm.page, 'auto');
  await give(gm.page, HERO);
  await gm.page.evaluate(async (name) => {
    const power = { name: 'Illumination (essai)', type: 'power', system: { id: 'ill' } };
    await game.actors.getName(name).createEmbeddedDocuments('Item', [power]);
  }, HERO);
  await expect.poll(() => action(player.page)).toBe(1);
  await given(false);
  await expect.poll(() => action(player.page)).toBe(0);
  await given(true);
  await expect.poll(() => action(player.page)).toBe(1);
  await settled(gm.page, player.page);

  await use(player.page, HERO, 'ces-illumination-simple-illusion');
  await choose(player.page, 'Chest');
  await click(player.page, CENTER);
  await expect
    .poll(() => infusions(gm.page, HERO))
    .toMatchObject([
      {
        points: 2,
        tile: true,
        location: 'Chest',
        upkeep: { every: 10, units: 'minutes' },
      },
    ]);
  for (const { src, name } of await tiles(player.page)) {
    expect(`${src} ${name}`).not.toMatch(/illusi/i);
  }
});

test('faute de points au tour de l’auteur, la tuile part avec l’infusion', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await give(gm.page, HERO);
  await gm.page.evaluate(async (name) => {
    const power = { name: 'Illumination (essai)', type: 'power', system: { id: 'ill' } };
    await game.actors.getName(name).createEmbeddedDocuments('Item', [power]);
  }, HERO);
  await settled(gm.page, player.page);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await use(player.page, HERO, 'ces-illumination-simple-illusion', 1);
  await choose(player.page, 'Chest');
  await click(player.page, CENTER);
  await expect.poll(() => infusions(gm.page, HERO)).toMatchObject([{ points: 1, tile: true }]);
  // Un point toutes les 10 minutes, soit 60 rounds : il n'en reste qu'un à compter.
  await gm.page.evaluate(
    async ([id, name]) => {
      const [{ effect }] = game.modules.get(id).api.infusions.by(game.actors.getName(name));
      await fromUuidSync(effect).setFlag(id, 'infusion.progress', 59);
    },
    [MODULE_ID, HERO] as const,
  );
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  if (await windowOf(player.page).count()) await answer(player.page, combat);
  await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
  await expect.poll(() => tiles(player.page)).toEqual([]);
});
