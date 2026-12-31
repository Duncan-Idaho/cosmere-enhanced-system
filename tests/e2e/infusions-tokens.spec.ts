// Les jetons créés (docs/api.md, § 11, issue #98) : l'auteur compose et place un jeton qui porte l'infusion et part avec
// elle, personnage compris. En Foundry 13 et 14. Actions fictives ; une compétence de base tient lieu de surge.
import type { Page } from '@playwright/test';
import { FOE, HERO } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { automate } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const LIGHT = 'essai-illusion-complexe';
const SOLID = 'essai-illusion-physique';
const LOOK = 'icons/svg/tower.svg';

const action = (id: string, token: object) => ({
  name: `Infusion (${id})`,
  type: 'action',
  img: 'icons/svg/aura.svg',
  system: {
    id,
    activation: {
      type: 'utility',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'inv',
          value: { min: 1, max: 5, actual: 2 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ],
    },
  },
  flags: {
    [MODULE_ID]: {
      action: {
        infuses: { surge: 'ath', into: ['character'], more: { ranks: 'ath' }, token },
      },
    },
  },
});

/** Les deux actions, 5 d'investiture et le rang 3 de la surge d'essai ; l'adversaire a une apparence à copier. */
async function prepare(gm: Page, author: string, mode: 'auto' | 'manual' = 'auto') {
  await automate(gm, mode);
  await gm.evaluate(
    async ([name, foe, look, items]) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.skills.ath.rank': 3 });
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': 5 });
      await actor.createEmbeddedDocuments('Item', items);
      const token = game.scenes.active.tokens.getName(foe);
      await token.update({ 'texture.src': look, displayName: CONST.TOKEN_DISPLAY_MODES.ALWAYS });
    },
    [author, FOE, LOOK, [action(LIGHT, {}), action(SOLID, { solid: 'ath' })]] as const,
  );
}

const dialog = (page: Page) => page.locator('.ces-picture-window');

async function use(page: Page, author: string, id: string, target?: string) {
  await page.evaluate(
    ([name, id, target]) => {
      for (const token of [...game.user.targets]) token.setTarget(false);
      if (target) {
        const model = canvas.tokens.placeables.find((each: any) => each.name === target);
        model.setTarget(true, { releaseOthers: true });
      }
      const actor = game.actors.getName(name);
      void actor.useItem(actor.items.find((each: any) => each.system.id === id));
    },
    [author, id, target] as const,
  );
  const consume = page.locator('.item-consume');
  await consume.locator('input[type="number"]').fill('2');
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(1);
}

async function compose(page: Page, fields: { name?: string; size?: string; count?: string } = {}) {
  for (const [name, value] of Object.entries(fields)) {
    await dialog(page).locator(`[name="${name}"]`).fill(value);
  }
  await dialog(page).locator('[data-action="ok"]').click();
  await expect(dialog(page)).toHaveCount(0);
}

const previewing = (page: Page) =>
  page.evaluate(() =>
    canvas.interface.children.some(
      (child: any) => child.constructor === (globalThis as any).PIXI.Sprite,
    ),
  );

/** Un clic au milieu d'une case. */
async function click(page: Page, x: number, y: number) {
  await expect.poll(() => previewing(page)).toBe(true);
  const at = await page.evaluate(
    ([x, y]) => {
      const point = canvas.stage.toGlobal({ x, y });
      const box = canvas.app.view.getBoundingClientRect();
      return { x: box.left + point.x, y: box.top + point.y };
    },
    [x, y] as const,
  );
  await page.mouse.move(at.x - 30, at.y - 30);
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await page.mouse.click(at.x, at.y);
}

/** Les personnages créés, et leurs jetons, tels que cette page les a. */
const made = (page: Page) =>
  page.evaluate(
    (id) =>
      game.actors.contents
        .filter((actor: any) => actor.flags[id]?.infusion)
        .map((actor: any) => ({
          name: actor.name as string,
          owner: actor.isOwner as boolean,
          visible: actor.visible as boolean,
          health: actor.system.resources.hea.value as number,
          max: (actor.system.resources.hea.max.value ?? actor.system.resources.hea.max) as number,
          defenses: ['phy', 'cog', 'spi'].map(
            (key) => actor.system.defenses[key].value ?? actor.system.defenses[key],
          ) as number[],
          tokens: game.scenes.contents.flatMap((scene: any) =>
            scene.tokens.contents
              .filter((token: any) => token.actorId === actor.id)
              .map((token: any) => ({
                scene: scene.name as string,
                name: token.name as string,
                img: token.texture.src as string,
                x: token.x as number,
                y: token.y as number,
                width: token.width as number,
              })),
          ),
        })),
    MODULE_ID,
  );

const infusions = (page: Page, author: string) =>
  page.evaluate(
    ([id, name]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ id, points, target, madeCarrier, parent, carrier }: any) => ({
          id: id as string,
          points: points as number | null,
          target: target as string,
          madeCarrier: !!madeCarrier,
          linked: !!parent,
          carrier: carrier.name as string,
        })),
    [MODULE_ID, author] as const,
  );

const investiture = (page: Page, author: string) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.inv.value as number, author);

/** Combien d'icônes cette page dessine sur les jetons créés. */
const icons = (page: Page) =>
  page.evaluate((id) => {
    const tokens = canvas.tokens.placeables.filter(
      (token: any) => token.actor?.flags[id]?.infusion,
    );
    return tokens.map(({ effects }: any) => effects.children.length - 1) as number[];
  }, MODULE_ID);

async function tidy(gm: { page: Page }, player: { page: Page }) {
  for (const { page } of [gm, player]) {
    if (await dialog(page).count()) await dialog(page).locator('[data-action="cancel"]').click();
    if (await previewing(page)) await page.keyboard.press('Escape');
  }
  await gm.page.evaluate(
    async ([name, id, foe]) => {
      for (const actor of game.actors.filter((each: any) => each.flags[id]?.infusion)) {
        await actor.delete();
      }
      for (const scene of game.scenes.contents) if (scene.name !== name) await scene.delete();
      const scene = game.scenes.getName(name);
      if (!scene.active) await scene.activate();
      // Le banc ne remet pas l'apparence d'un jeton.
      await scene.tokens
        .getName(foe)
        .update({ 'texture.src': 'icons/svg/mystery-man.svg', displayName: 0 });
    },
    [WORLD.scene, MODULE_ID, FOE] as const,
  );
  for (const { page } of [gm, player]) {
    await page.waitForFunction((name) => canvas.ready && canvas.scene?.name === name, WORLD.scene);
  }
  await settled(gm.page, player.page);
}

test.beforeEach(({ gm, player }) => tidy(gm, player));
test.afterEach(({ gm, player }) => tidy(gm, player));

test('un joueur copie un garde : même jeton, qu’il possède et déplace ; l’arrêt emporte tout', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, HERO);
  await settled(gm.page, player.page);
  await use(player.page, HERO, LIGHT, FOE);
  await expect(dialog(player.page).locator('[name="look"]:checked')).toHaveValue(LOOK);
  await compose(player.page);
  await click(player.page, 1050, 350);
  await expect
    .poll(() => infusions(player.page, HERO))
    .toMatchObject([{ points: 2, target: 'character', madeCarrier: true, carrier: FOE }]);
  for (const page of [gm.page, player.page]) {
    await expect
      .poll(() => made(page))
      .toMatchObject([
        { name: FOE, owner: true, tokens: [{ name: FOE, img: LOOK, x: 1000, y: 300, width: 1 }] },
      ]);
    await expect.poll(() => icons(page)).toEqual([1]);
  }
  // Le modèle n'est pas infusé.
  const model = await gm.page.evaluate(
    ([id, name]) =>
      game.modules.get(id).api.infusions.on(game.actors.getName(name)).length as number,
    [MODULE_ID, FOE] as const,
  );
  expect(model).toBe(0);
  expect(await investiture(gm.page, HERO)).toBe(3);
  // Il n'est dans aucune rencontre, et l'auteur le déplace.
  await player.page.evaluate(async (id) => {
    const token = game.scenes.active.tokens.find((each: any) => each.actor?.flags[id]?.infusion);
    await token.update({ x: 1100 });
  }, MODULE_ID);
  await expect.poll(async () => (await made(gm.page))[0]?.tokens[0]?.x).toBe(1100);

  const [{ id }] = (await infusions(player.page, HERO)) as [{ id: string }];
  await player.page.evaluate(([module, id]) => game.modules.get(module).api.infusions.end(id), [
    MODULE_ID,
    id,
  ] as const);
  await expect.poll(() => made(gm.page)).toEqual([]);
  await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
  expect(await gm.page.evaluate(() => game.scenes.active.tokens.size)).toBe(3);
});

test('l’illusion d’un PNJ : le joueur voit un jeton ordinaire ; seul le MJ voit l’infusion', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, FOE);
  await settled(gm.page, player.page);
  await player.page.evaluate(() => {
    const g = globalThis as any;
    g.__floating = [];
    const { interface: layer } = canvas;
    const original = layer.createScrollingText;
    layer.createScrollingText = function (...args: any[]) {
      g.__floating.push(args[1]);
      return original.apply(this, args);
    };
  });
  await use(gm.page, FOE, LIGHT, FOE);
  await compose(gm.page);
  await click(gm.page, 1050, 350);
  await expect.poll(() => icons(gm.page)).toEqual([1]);
  await expect.poll(() => icons(player.page)).toEqual([0]);
  expect(await made(player.page)).toMatchObject([
    { name: FOE, owner: false, visible: false, tokens: [{ name: FOE, img: LOOK }] },
  ]);
  const cards = (page: Page) =>
    page.evaluate(() =>
      game.messages.contents
        .filter((message: any) => message.flags['cosmere-rpg']?.message?.item)
        .map((message: any) => message.visible as boolean),
    );
  expect(await cards(gm.page)).toEqual([true]);
  expect((await cards(player.page)).filter(Boolean)).toEqual([]);
  const [{ id }] = (await infusions(gm.page, FOE)) as [{ id: string }];
  await gm.page.evaluate(([module, id]) => game.modules.get(module).api.infusions.end(id), [
    MODULE_ID,
    id,
  ] as const);
  await expect.poll(() => made(player.page)).toEqual([]);
  await settled(gm.page, player.page);
  expect(await player.page.evaluate(() => (globalThis as any).__floating)).toEqual([]);
});

/** Les dégâts du système, chez le MJ. */
const hurt = (page: Page, amount: number) =>
  page.evaluate(
    async ([id, amount]) => {
      const actor = game.actors.find((each: any) => each.flags[id]?.infusion);
      await actor.applyDamage([{ amount, type: 'impact' }]);
    },
    [MODULE_ID, amount] as const,
  );

test('l’illusion physique a 15 de santé à 3 rangs ; à 0 elle part et les points sont perdus', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, HERO);
  await settled(gm.page, player.page);
  const mod = await gm.page.evaluate((name) => {
    const { mod } = game.actors.getName(name).system.skills.ath;
    return (mod.value ?? mod) as number;
  }, HERO);
  await use(player.page, HERO, SOLID);
  await compose(player.page, { name: 'Ours', size: '40' });
  await click(player.page, 1100, 350);
  await expect
    .poll(() => made(player.page))
    .toMatchObject([
      {
        name: 'Ours',
        health: 15,
        max: 15,
        defenses: [10 + mod, 10 + mod, 10 + mod],
        // 40 pieds demandés, 10 au plus au rang 3.
        tokens: [{ name: 'Ours', width: 2 }],
      },
    ]);
  await hurt(gm.page, 14);
  await settled(gm.page, player.page);
  expect(await made(gm.page)).toMatchObject([{ health: 1 }]);
  await hurt(gm.page, 5);
  await expect.poll(() => made(player.page)).toEqual([]);
  expect(await infusions(gm.page, HERO)).toEqual([]);
  expect(await investiture(gm.page, HERO)).toBe(3);
});

test('en manuel, à 0 santé, la fin attend un clic', async ({ gm, player }) => {
  await prepare(gm.page, HERO, 'manual');
  await settled(gm.page, player.page);
  await use(player.page, HERO, SOLID);
  await compose(player.page);
  await click(player.page, 1050, 350);
  await expect.poll(() => made(gm.page)).toHaveLength(1);
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    g.__due = null;
    const hook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.rule === 'infusion.broken' && event.phase === 'due') {
        g.__due = event.request;
        Hooks.off(`${id}.rule`, hook);
      }
    });
  }, MODULE_ID);
  await hurt(gm.page, 20);
  await expect.poll(() => gm.page.evaluate(() => !!(globalThis as any).__due)).toBe(true);
  await settled(gm.page, player.page);
  // Ni Unconscious ni Prone.
  const statuses = await gm.page.evaluate(
    (id) => [...game.actors.find((each: any) => each.flags[id]?.infusion).statuses],
    MODULE_ID,
  );
  expect(statuses).toEqual([]);
  const request = await gm.page.evaluate(() => (globalThis as any).__due);
  await player.page.evaluate(([id, request]) => game.modules.get(id).api.rules.run(request), [
    MODULE_ID,
    request,
  ] as const);
  await expect.poll(() => made(player.page)).toEqual([]);
});

test('trois jetons d’un seul usage : la fin du premier finit les autres', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, HERO);
  await settled(gm.page, player.page);
  await use(player.page, HERO, LIGHT, FOE);
  await compose(player.page, { count: '4' });
  for (const x of [950, 1050, 1150]) await click(player.page, x, 350);
  // Échap au quatrième : les trois posés restent.
  await expect.poll(() => previewing(player.page)).toBe(true);
  await player.page.keyboard.press('Escape');
  await expect.poll(() => made(gm.page)).toHaveLength(3);
  await expect
    .poll(async () =>
      (await infusions(gm.page, HERO)).map(({ linked }: { linked: boolean }) => linked).sort(),
    )
    .toEqual([false, true, true]);
  // Une cible en plus finit seule.
  const drop = (linked: boolean) =>
    gm.page.evaluate(
      async ([id, name, linked]) => {
        const { api } = game.modules.get(id);
        const all = api.infusions.by(game.actors.getName(name));
        const { carrier } = all.find((each: any) => !!each.parent === linked);
        const { id: actor } = fromUuidSync(carrier.uuid);
        const token = game.scenes.active.tokens.find((each: any) => each.actorId === actor);
        await token.delete();
      },
      [MODULE_ID, HERO, linked] as const,
    );
  await drop(true);
  await expect.poll(() => made(gm.page)).toHaveLength(2);
  await settled(gm.page, player.page);
  expect(await infusions(gm.page, HERO)).toHaveLength(2);
  await drop(false);
  await expect.poll(() => made(gm.page)).toEqual([]);
  await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
});

test('renoncer rend l’investiture, à la fenêtre comme sur la carte', async ({ gm, player }) => {
  await prepare(gm.page, HERO);
  await settled(gm.page, player.page);
  await use(player.page, HERO, LIGHT);
  await dialog(player.page).locator('[data-action="cancel"]').click();
  await expect.poll(() => investiture(gm.page, HERO)).toBe(5);
  await use(player.page, HERO, LIGHT);
  await compose(player.page);
  await expect.poll(() => previewing(player.page)).toBe(true);
  await player.page.keyboard.press('Escape');
  await expect.poll(() => investiture(gm.page, HERO)).toBe(5);
  await settled(player.page, gm.page);
  expect(await made(gm.page)).toEqual([]);
  expect(await infusions(gm.page, HERO)).toEqual([]);
});

test('rechargement, copies du jeton, du personnage et de la scène, suppressions : rien d’oublié', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, HERO);
  await settled(gm.page, player.page);
  const place = async () => {
    await use(player.page, HERO, LIGHT, FOE);
    await compose(player.page);
    await click(player.page, 1050, 350);
    await expect.poll(() => made(gm.page)).toHaveLength(1);
    await settled(gm.page, player.page);
  };
  const one = [{ tokens: [{ scene: WORLD.scene, x: 1000 }] }];
  await place();
  await reload(gm.page);
  await settled(gm.page, player.page);
  expect(await made(gm.page)).toMatchObject(one);

  const act = (what: 'token' | 'actor' | 'scene' | 'effect' | 'copyToken' | 'copyActor') =>
    gm.page.evaluate(
      async ([id, what]) => {
        const actor = game.actors.find((each: any) => each.flags[id]?.infusion);
        const scene = game.scenes.active;
        const token = scene.tokens.find((each: any) => each.actorId === actor.id);
        if (what === 'token') await token.delete();
        if (what === 'actor') await actor.delete();
        if (what === 'effect') await actor.effects.contents[0].delete();
        if (what === 'copyActor') await actor.clone({}, { save: true });
        if (what === 'scene') await scene.clone({ name: 'Copie (essai)' }, { save: true });
        if (what === 'copyToken') {
          await scene.createEmbeddedDocuments('Token', [{ ...token.toObject(), x: 300 }]);
        }
      },
      [MODULE_ID, what] as const,
    );
  for (const copy of ['copyToken', 'copyActor', 'scene'] as const) {
    await act(copy);
    await expect
      .poll(async () =>
        (await made(gm.page)).map(({ tokens }: { tokens: object[] }) => tokens.length),
      )
      .toEqual([1]);
    expect(await made(gm.page)).toMatchObject(one);
    expect(await infusions(gm.page, HERO)).toMatchObject([{ points: 2 }]);
  }

  for (const gone of ['token', 'actor', 'effect'] as const) {
    if (!(await made(gm.page)).length) {
      await gm.page.evaluate(
        (name) => game.actors.getName(name).update({ 'system.resources.inv.value': 5 }),
        HERO,
      );
      await place();
    }
    await act(gone);
    await expect.poll(() => made(gm.page), gone).toEqual([]);
    await expect.poll(() => infusions(gm.page, HERO), gone).toEqual([]);
    // Le personnage supprimé, son jeton suit.
    await expect.poll(() => gm.page.evaluate(() => game.scenes.active.tokens.size), gone).toBe(3);
  }

  // Sur une autre scène, qui est ensuite supprimée.
  await gm.page.evaluate(() => game.scenes.getName('Copie (essai)').activate());
  for (const { page } of [gm, player]) {
    await page.waitForFunction(() => canvas.ready && canvas.scene?.name === 'Copie (essai)');
  }
  await place();
  await gm.page.evaluate(async (name) => {
    await game.scenes.getName(name).activate();
    await game.scenes.getName('Copie (essai)').delete();
  }, WORLD.scene);
  await expect.poll(() => made(gm.page)).toEqual([]);
  await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
});
