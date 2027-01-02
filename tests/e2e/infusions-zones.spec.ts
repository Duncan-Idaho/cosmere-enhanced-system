// Les zones d'une infusion posée sur un lieu (docs/api.md, § 11, issue #96) : en Foundry 14, une région que l'auteur place
// à la souris, qui colle qui y entre et part avec l'infusion ; en Foundry 13, rien que le texte du lieu. Objets fictifs ;
// une compétence de base tient lieu de surge.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO } from './combat';
import { expect, test } from './fixtures';
import { BOOK, give as giveBook } from './handbook';
import { reload, settled } from './foundry';
import { automate, invest } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const V14 = process.env.E2E_GENERATION === '14';

const TALENT = 'essai-colle-vivante';
const steps = [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }];
const activation = {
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
};
const stored = (id: string, name: string, statuses: string[], apply: object) => ({
  _id: id,
  name,
  transfer: false,
  statuses,
  flags: { [MODULE_ID]: { apply: { target: 'targets', on: 'enter', ...apply } } },
});
const STUCK = 'Collé : piège (essai)';
const TRAP = {
  name: 'Piège (essai)',
  type: 'action',
  system: { id: 'essai-piege', activation },
  effects: [
    stored('essaicolle000000', STUCK, ['immobilized'], { withoutTalent: TALENT }),
    stored('essaientrave0000', STUCK, ['restrained'], { talent: TALENT }),
  ],
  flags: {
    [MODULE_ID]: { action: { infuses: { surge: 'ath', into: ['location'], zone: {} } } },
  },
};
const SLICK = {
  name: 'Sol glissant (essai)',
  type: 'action',
  system: { id: 'essai-glisse', activation },
  effects: [
    stored('essaiglisse00000', 'À terre : sol glissant (essai)', ['prone'], {
      test: { skill: 'agi', versus: 'ath' },
    }),
  ],
  flags: {
    [MODULE_ID]: { action: { infuses: { surge: 'ath', into: ['location'], zone: {} } } },
  },
};
const LIVING = { name: 'Colle vivante (essai)', type: 'talent', system: { id: TALENT } };

/** Le coin haut gauche de la zone d'essai : deux cases de côté au rang 3. */
const ZONE = { x: 1000, y: 300 };
const CENTER = { x: ZONE.x + 100, y: ZONE.y + 100 };
const INSIDE = [
  { x: 1000, y: 300 },
  { x: 1100, y: 300 },
];
const OUTSIDE = { x: 700, y: 300 };

/** Donne les objets à l'auteur, au rang 3 de la surge d'essai. */
const give = (gm: Page, author: string, items: object[]) =>
  gm.evaluate(
    async ([name, items]) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.skills.ath.rank': 3 });
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': 5 });
      await actor.createEmbeddedDocuments('Item', items);
    },
    [author, items] as const,
  );

/** Pose un jeton sans le faire marcher. */
const put = (gm: Page, name: string, { x, y }: { x: number; y: number }) =>
  gm.evaluate(
    async ([name, x, y]) => {
      const token = game.scenes.active.tokens.getName(name);
      await token.update({ x, y }, { animate: false, teleport: true });
    },
    [name, x, y] as const,
  );

/** Le jeton marche jusque-là, d'un trait, chez qui le déplace. */
const walk = async (page: Page, name: string, { x, y }: { x: number; y: number }) => {
  await page.evaluate(
    async ([name, x, y]) => {
      const token = game.scenes.active.tokens.getName(name);
      await token.update({ x, y });
      await token.object?.movementAnimationPromise;
    },
    [name, x, y] as const,
  );
};

const position = (page: Page, name: string) =>
  page.evaluate((name) => {
    const { x, y } = game.scenes.active.tokens.getName(name);
    return { x, y };
  }, name);

/** Le point de la scène, dans la fenêtre du navigateur. */
const onScreen = (page: Page, { x, y }: { x: number; y: number }) =>
  page.evaluate(
    ([x, y]) => {
      const point = canvas.stage.toGlobal({ x, y });
      const box = canvas.app.view.getBoundingClientRect();
      return { x: box.left + point.x, y: box.top + point.y };
    },
    [x, y] as const,
  );

/** L'auteur utilise l'action et valide la dépense proposée (2). */
async function use(page: Page, author: string, id: string) {
  await page.evaluate(
    ([name, id]) => {
      for (const token of [...game.user.targets]) token.setTarget(false);
      const actor = game.actors.getName(name);
      void actor.useItem(actor.items.find((each: any) => each.system.id === id));
    },
    [author, id] as const,
  );
  const consume = page.locator('.item-consume');
  await consume.locator('input[type="number"]').fill('2');
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
}

/** Le placement de Foundry suit la souris : un clic pose la zone. */
async function click(page: Page, point: { x: number; y: number }) {
  await expect
    .poll(() => page.evaluate(() => !!canvas.regions.preview?.children?.length))
    .toBe(true);
  const { x, y } = await onScreen(page, point);
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.click(x, y);
}

const zones = (page: Page) =>
  page.evaluate(
    (id) =>
      game.scenes.contents.flatMap((scene: any) =>
        scene.regions.contents
          .filter((region: any) => region.flags[id])
          .map((region: any) => ({
            scene: scene.name,
            name: region.name,
            linked: !!region.flags[id].infusion,
            pending: !!region.flags[id].pending,
            visibility: region.visibility,
            box: region.bounds,
            behaviors: region.behaviors.contents.map((each: any) => each.type),
          })),
      ),
    MODULE_ID,
  );

/** Les états que la zone tient chez ce personnage. */
const held = (page: Page, name: string) =>
  page.evaluate(
    ([id, name]) =>
      game.actors
        .getName(name)
        .effects.filter((effect: any) => effect.flags[id]?.from)
        .flatMap((effect: any) => [...effect.statuses])
        .sort(),
    [MODULE_ID, name] as const,
  );

const infusions = (page: Page, author: string) =>
  page.evaluate(
    ([id, name]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ id, points, target, location, zone, effect }: any) => ({
          id,
          points,
          target,
          location,
          zone: !!zone,
          name: fromUuidSync(effect).name,
        })),
    [MODULE_ID, author] as const,
  );

const statuses = (page: Page, name: string) =>
  page.evaluate((name) => [...game.actors.getName(name).statuses].sort() as string[], name);

/** Les points des poses en attente du personnage. */
const pending = (page: Page) =>
  page.evaluate(
    ([id, name]) =>
      Object.values(game.modules.get(id).api.infusions.pending(game.actors.getName(name))).map(
        (trace: any) => trace.points as number,
      ),
    [MODULE_ID, HERO] as const,
  );

/** Relève dans la page les annonces de la règle des zones. */
const watch = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__zone = { log: [] as object[] };
    g.__zone.hook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.rule === 'infusion.zone') g.__zone.log.push(event);
    });
  }, MODULE_ID);

const seen = (page: Page) =>
  page.evaluate(() =>
    ((globalThis as any).__zone?.log ?? [])
      .filter(({ phase }: any) => phase === 'due')
      .map(({ phase, request }: any) => ({
        phase,
        actor: fromUuidSync(request.actor)?.name as string,
        test: request.data.test,
      })),
  );

// Le monde d'essai ne rend ni les régions ni les scènes ajoutées.
async function tidy(gm: { page: Page }, player: { page: Page }) {
  for (const { page } of [gm, player]) {
    if (await page.evaluate(() => !!canvas.regions?.preview?.children?.length)) {
      await page.keyboard.press('Escape');
    }
    await page.evaluate((id) => {
      const g = globalThis as any;
      if (g.__zone) Hooks.off(`${id}.rule`, g.__zone.hook);
      delete g.__zone;
    }, MODULE_ID);
  }
  await gm.page.evaluate(async (name) => {
    for (const scene of game.scenes.contents) {
      if (scene.name !== name) await scene.delete();
      else {
        if (!scene.active) await scene.activate();
        const ids = scene.regions?.map((region: any) => region.id) ?? [];
        if (ids.length) await scene.deleteEmbeddedDocuments('Region', ids);
      }
    }
  }, WORLD.scene);
  for (const { page } of [gm, player]) {
    await page.waitForFunction((name) => canvas.ready && canvas.scene?.name === name, WORLD.scene);
  }
}

test.beforeEach(({ gm, player }) => tidy(gm, player));
test.afterEach(({ gm, player }) => tidy(gm, player));

test.describe('Foundry 14', () => {
  test.skip(!V14, 'les régions de scène que le socle lit sont celles de Foundry 14');

  test('un piège colle qui s’y trouve ; libéré, on n’est repris qu’en y rentrant ; sa fin libère tout le monde', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [TRAP]);
    await put(gm.page, FOE, INSIDE[0]!);
    await put(gm.page, ALLY, INSIDE[1]!);
    await settled(gm.page, player.page);

    await use(player.page, HERO, 'essai-piege');
    await click(player.page, CENTER);

    await expect
      .poll(() => infusions(gm.page, HERO))
      .toMatchObject([
        { points: 2, target: 'location', zone: true, name: /^Piège \(essai\) \(.+\) \[2\]$/ },
      ]);
    await expect
      .poll(() => zones(gm.page))
      .toMatchObject([
        {
          name: 'Piège (essai)',
          linked: true,
          pending: false,
          box: { x: ZONE.x, y: ZONE.y, width: 200, height: 200 },
          behaviors: ['applyActiveEffect'],
        },
      ]);
    // Alliés compris, jamais l'auteur.
    await expect.poll(() => held(gm.page, FOE)).toEqual(['immobilized']);
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['immobilized']);
    expect(await held(gm.page, HERO)).toEqual([]);
    expect(
      await gm.page.evaluate(
        (name) => game.actors.getName(name).effects.map((effect: any) => effect.name),
        ALLY,
      ),
    ).toContain(STUCK);

    // L'allié se libère : lui seul.
    await player.page.evaluate(
      async ([id, name]) => {
        const actor = game.actors.getName(name);
        await actor.effects.find((effect: any) => effect.flags[id]?.from).delete();
      },
      [MODULE_ID, ALLY] as const,
    );
    await settled(player.page, gm.page);
    expect(await held(gm.page, ALLY)).toEqual([]);
    expect(await held(gm.page, FOE)).toEqual(['immobilized']);

    // Il traverse le reste de la zone sans être repris, sort, rentre : il est repris.
    await walk(player.page, ALLY, { x: 1100, y: 400 });
    await settled(player.page, gm.page);
    expect(await held(gm.page, ALLY)).toEqual([]);
    await walk(player.page, ALLY, { x: 1100, y: 600 });
    await settled(player.page, gm.page);
    expect(await held(gm.page, ALLY)).toEqual([]);
    await walk(player.page, ALLY, { x: 1100, y: 400 });
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['immobilized']);

    // La fin de l'infusion libère tout le monde, et la zone part avec elle.
    const [{ id }] = (await infusions(gm.page, HERO)) as [{ id: string }];
    await player.page.evaluate(([module, id]) => game.modules.get(module).api.infusions.end(id), [
      MODULE_ID,
      id,
    ] as const);
    await expect.poll(() => zones(gm.page)).toEqual([]);
    await expect.poll(() => held(gm.page, FOE)).toEqual([]);
    await expect.poll(() => held(gm.page, ALLY)).toEqual([]);
  });

  test('un déplacement d’un trait s’arrête au bord du piège ; un jeton en vol passe au-dessus', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [TRAP]);
    await put(gm.page, ALLY, OUTSIDE);
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-piege');
    await click(player.page, CENTER);
    await expect.poll(() => zones(gm.page)).toMatchObject([{ behaviors: ['applyActiveEffect'] }]);
    await settled(gm.page, player.page);

    // De l'autre côté de la zone, d'un trait : pris à l'entrée, il n'en sort pas.
    await walk(player.page, ALLY, { x: 1300, y: 300 });
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['immobilized']);
    await settled(player.page, gm.page);
    const { x, y } = await position(gm.page, ALLY);
    // Le centre du jeton vient de passer le bord.
    expect({ inside: x >= ZONE.x - 50 && x < ZONE.x, y }).toEqual({ inside: true, y: 300 });

    // En vol, au-dessus : la zone est au sol.
    await gm.page.evaluate(
      async ([name, x, y]) => {
        const token = game.scenes.active.tokens.getName(name);
        await token.update({ x, y, elevation: 10 }, { animate: false, teleport: true });
      },
      [FOE, OUTSIDE.x, OUTSIDE.y + 100] as const,
    );
    await walk(gm.page, FOE, { x: 1100, y: 400 });
    await settled(gm.page, player.page);
    expect(await held(gm.page, FOE)).toEqual([]);
  });

  test('avec le talent, l’autre effet ; en manuel, l’entrée est annoncée et rien n’est posé', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'manual');
    await give(gm.page, HERO, [TRAP, LIVING]);
    await put(gm.page, ALLY, OUTSIDE);
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-piege');
    // Le lieu est chez l'auteur : même en manuel, la pose est faite.
    await click(player.page, CENTER);
    await expect.poll(() => zones(gm.page)).toMatchObject([{ pending: false, linked: true }]);
    await settled(gm.page, player.page);

    await watch(player.page);
    await walk(player.page, ALLY, { x: 1000, y: 300 });
    await expect.poll(() => seen(player.page)).toMatchObject([{ phase: 'due', actor: ALLY }]);
    await settled(player.page, gm.page);
    expect(await held(gm.page, ALLY)).toEqual([]);
    // Le geste « à la main ».
    await player.page.evaluate(
      (id) => game.modules.get(id).api.rules.run((globalThis as any).__zone.log[0].request),
      MODULE_ID,
    );
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['restrained']);
  });

  test('le piège d’un PNJ : invisible aux joueurs, et il colle quand même', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, FOE, [TRAP]);
    await settled(gm.page, player.page);
    await use(gm.page, FOE, 'essai-piege');
    await click(gm.page, CENTER);
    await expect
      .poll(() => zones(gm.page))
      .toMatchObject([{ linked: true, behaviors: ['applyActiveEffect'] }]);
    await settled(gm.page, player.page);
    const shown = (page: Page) =>
      page.evaluate(() =>
        canvas.regions.placeables.map((region: any) => region.visible as boolean),
      );
    expect(await shown(gm.page)).toEqual([true]);
    expect(await shown(player.page)).toEqual([false]);
    expect(await gm.page.evaluate(() => game.scenes.active.regions.contents[0].visibility)).toBe(
      await gm.page.evaluate(() => CONST.REGION_VISIBILITY.GAMEMASTER),
    );

    await walk(player.page, HERO, { x: 1000, y: 300 });
    await expect.poll(() => held(gm.page, HERO)).toEqual(['immobilized']);
    expect(await held(gm.page, FOE)).toEqual([]);
  });

  test('changement de scène, rechargement, copie de la scène : ni double effet, ni zone orpheline', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [TRAP]);
    await put(gm.page, FOE, INSIDE[0]!);
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-piege');
    await click(player.page, CENTER);
    await expect.poll(() => held(gm.page, FOE)).toEqual(['immobilized']);
    await settled(gm.page, player.page);
    const one = [{ scene: WORLD.scene, linked: true }];
    const count = (page: Page) =>
      page.evaluate(
        ([id, name]) =>
          game.actors.getName(name).effects.filter((effect: any) => effect.flags[id]?.from).length,
        [MODULE_ID, FOE] as const,
      );

    // La copie emporte la région : elle désigne une infusion dont la zone est ailleurs.
    await gm.page.evaluate(async () => {
      const scene = game.scenes.active;
      await Scene.create({
        ...scene.toObject(),
        _id: undefined,
        name: 'Copie (essai)',
        active: false,
      });
    });
    await expect.poll(() => gm.page.evaluate(() => game.scenes.size)).toBe(2);
    await expect.poll(() => zones(gm.page)).toMatchObject(one);
    expect(await zones(gm.page)).toHaveLength(1);

    // On passe sur la copie, puis on revient.
    for (const name of ['Copie (essai)', WORLD.scene]) {
      await gm.page.evaluate((name) => game.scenes.getName(name).activate(), name);
      for (const { page } of [gm, player]) {
        await page.waitForFunction((name) => canvas.ready && canvas.scene?.name === name, name);
      }
      await settled(gm.page, player.page);
      expect(await zones(gm.page)).toMatchObject(one);
      expect(await count(gm.page)).toBe(1);
    }

    await reload(gm.page);
    await reload(player.page);
    await settled(gm.page, player.page);
    expect(await zones(gm.page)).toMatchObject(one);
    expect(await zones(gm.page)).toHaveLength(1);
    expect(await count(gm.page)).toBe(1);
    expect(await infusions(gm.page, HERO)).toHaveLength(1);

    // Supprimer la zone finit l'infusion.
    await gm.page.evaluate(() => game.scenes.active.regions.contents[0].delete());
    await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
    await expect.poll(() => held(gm.page, FOE)).toEqual([]);
  });

  test('sol glissant : chaque entrée propose le test, sans rien poser ; raté, on est à terre', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [SLICK]);
    await put(gm.page, ALLY, OUTSIDE);
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-glisse');
    await click(player.page, CENTER);
    await expect.poll(() => zones(gm.page)).toMatchObject([{ linked: true }]);
    await settled(gm.page, player.page);

    await watch(player.page);
    const due = { phase: 'due', actor: ALLY, test: { skill: 'agi', versus: 'ath' } };
    await walk(player.page, ALLY, { x: 1000, y: 300 });
    await expect.poll(() => seen(player.page)).toMatchObject([due]);
    await settled(player.page, gm.page);
    expect(await statuses(gm.page, ALLY)).toEqual([]);
    // L'auteur ne glisse pas.
    await walk(player.page, HERO, { x: 1100, y: 400 });
    await settled(player.page, gm.page);
    expect(await seen(player.page)).toHaveLength(1);

    // Le test est raté : qui le juge joue la règle.
    await player.page.evaluate(
      (id) => game.modules.get(id).api.rules.run((globalThis as any).__zone.log[0].request),
      MODULE_ID,
    );
    await expect.poll(() => statuses(gm.page, ALLY)).toEqual(['prone']);
    // À terre, il n'est pas tenu par la zone : il ressort et rentre, le test est redemandé.
    expect(await held(gm.page, ALLY)).toEqual([]);
    await walk(player.page, ALLY, OUTSIDE);
    await walk(player.page, ALLY, { x: 1000, y: 300 });
    await expect.poll(() => seen(player.page)).toMatchObject([due, due]);
  });

  test(
    'le lieu d’une action générale du livre reçoit le repère d’une case',
    { tag: '@handbook' },
    async ({ gm, player }) => {
      await automate(gm.page, 'auto');
      await give(gm.page, HERO, []);
      await giveBook(gm.page, HERO, ['chs'], { chs: 1 });
      await player.page.evaluate(
        async ([id, name, print]) => {
          const { catalog, infusions } = game.modules.get(id).api;
          const actor = game.actors.getName(name);
          const nested = (items: any[]): any[] =>
            items.flatMap((item) => [item, ...nested([...(item.items ?? [])])]);
          const action = nested([...actor.items]).find(
            (item) => !!item.system.id && catalog.fingerprint(item.system.id) === print,
          );
          const result = await infusions.infuse(actor, {
            surge: 'chs',
            points: 2,
            into: { location: 'le muret (essai)' },
            origin: action.uuid,
          });
          if (!result.ok) throw new Error(result.refused);
        },
        [MODULE_ID, HERO, BOOK.cohesion] as const,
      );
      await settled(gm.page, player.page);
      const id = await player.page.evaluate(async (name) => {
        const { sheet } = game.actors.getName(name);
        await sheet.render(true);
        sheet.setPosition({ left: 0, top: 0 });
        return sheet.id as string;
      }, HERO);
      const sheet = player.page.locator(`[id="${id}"]`);
      await sheet.locator('nav [data-tab="effects"]').first().click();
      await sheet.locator('.ces-infusion button').first().click();
      await click(player.page, { x: 1350, y: 350 });
      await expect
        .poll(() => zones(gm.page))
        .toMatchObject([{ linked: true, box: { width: 100, height: 100 }, behaviors: [] }]);
    },
  );

  test('le repère d’une case, placé depuis la fiche : il dit où est l’infusion ; le supprimer la finit', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    // De la place pour reprendre.
    await invest(gm.page, 3);
    await player.page.evaluate(
      async ([id, name]) => {
        const result = await game.modules.get(id).api.infusions.infuse(game.actors.getName(name), {
          surge: 'ath',
          points: 2,
          into: { location: 'Serrure (essai)' },
        });
        if (!result.ok) throw new Error(result.refused);
      },
      [MODULE_ID, HERO] as const,
    );
    await settled(gm.page, player.page);
    const id = await player.page.evaluate(async (name) => {
      const { sheet } = game.actors.getName(name);
      await sheet.render(true);
      sheet.setPosition({ left: 0, top: 0 });
      return sheet.id as string;
    }, HERO);
    const sheet = player.page.locator(`[id="${id}"]`);
    await sheet.locator('nav [data-tab="effects"]').first().click();
    await sheet.locator('.ces-infusion button').first().click();
    await click(player.page, { x: 1350, y: 350 });
    await expect
      .poll(() => zones(gm.page))
      .toMatchObject([
        {
          name: 'Serrure (essai)',
          linked: true,
          box: { x: 1300, y: 300, width: 100, height: 100 },
          behaviors: [],
        },
      ]);
    await expect
      .poll(() => infusions(gm.page, HERO))
      .toMatchObject([{ points: 2, location: 'Serrure (essai)', zone: true }]);
    // Le bouton n'a plus lieu d'être.
    await expect(sheet.locator('.ces-infusion button:not(.ces-open)')).toHaveCount(2);

    // Les distances se lisent de l'auteur au repère : la fenêtre de reprise le dit, et refuse hors de portée.
    await gm.page.evaluate((id) => game.settings.set(id, 'infusionsInReach', true), MODULE_ID);
    await settled(gm.page, player.page);
    const window = player.page.locator('dialog.ces-recover, .application.ces-recover');
    const row = window.locator('.form-group[data-infusion]');
    const open = async () => {
      await sheet.locator('nav [data-tab="effects"]').first().click();
      await sheet.locator('.ces-infusion button:not(.ces-open)').last().click();
      await expect(row).toHaveCount(1);
    };
    const close = async () => {
      await window.locator('button[data-action="cancel"]').click();
      await expect(window).toHaveCount(0);
    };
    await open();
    await expect(row).toContainText(/\(30 (ft|pieds), /);
    await expect(row.locator('input[name="points"]')).toBeDisabled();
    await close();
    await put(gm.page, HERO, { x: 1200, y: 300 });
    await settled(gm.page, player.page);
    await open();
    await expect(row).toContainText(/\(5 (ft|pieds)\)/);
    await expect(row.locator('input[name="points"]')).toBeEnabled();
    await close();
    await player.page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);

    await gm.page.evaluate(() => game.scenes.active.regions.contents[0].delete());
    await expect.poll(() => infusions(gm.page, HERO)).toEqual([]);
  });

  test('Échap renonce au placement : le lieu reste à dire, comme en Foundry 13', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [TRAP]);
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-piege');
    await expect
      .poll(() => player.page.evaluate(() => !!canvas.regions.preview?.children?.length))
      .toBe(true);
    await player.page.keyboard.press('Escape');
    await expect.poll(() => pending(gm.page)).toEqual([2]);
    await settled(player.page, gm.page);
    expect(await zones(gm.page)).toEqual([]);
    expect(await infusions(gm.page, HERO)).toEqual([]);
  });
  test('le MJ déplace la zone : qui se trouve dessous est pris', async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    await give(gm.page, HERO, [TRAP]);
    await put(gm.page, ALLY, { x: 400, y: 300 });
    await settled(gm.page, player.page);
    await use(player.page, HERO, 'essai-piege');
    await click(player.page, CENTER);
    await expect.poll(() => zones(gm.page)).toMatchObject([{ linked: true }]);
    await settled(gm.page, player.page);
    expect(await held(gm.page, ALLY)).toEqual([]);
    await gm.page.evaluate(async () => {
      const [region] = game.scenes.active.regions.contents;
      const [shape] = region.toObject().shapes;
      await region.update({ shapes: [{ ...shape, x: 400, y: 300 }] });
    });
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['immobilized']);
  });

  test('copie d’une scène dont un jeton non lié tient un piège : la copie n’a ni zone ni effet de trop', async ({
    gm,
    player,
  }) => {
    await automate(gm.page, 'auto');
    await put(gm.page, ALLY, INSIDE[0]!);
    await gm.page.evaluate(
      async ([name, items]) => {
        const actorId = game.actors.getName(name).id;
        const data = { name: 'Piégeur (essai)', actorId, actorLink: false, x: 700, y: 300 };
        const [token] = await canvas.scene.createEmbeddedDocuments('Token', [data]);
        await token.actor.update({ 'system.skills.ath.rank': 3 });
        await token.actor.update({
          'system.resources.inv.max': { override: 5, useOverride: true },
        });
        await token.actor.update({ 'system.resources.inv.value': 5 });
        await token.actor.createEmbeddedDocuments('Item', items);
      },
      [FOE, [TRAP]] as const,
    );
    await settled(gm.page, player.page);
    await gm.page.evaluate(() => {
      const { actor } = game.scenes.active.tokens.getName('Piégeur (essai)');
      void actor.useItem(actor.items.find((each: any) => each.system.id === 'essai-piege'));
    });
    const consume = gm.page.locator('.item-consume');
    await consume.locator('input[type="number"]').fill('2');
    await consume.locator('input[type="number"]').blur();
    await consume.locator('[data-action="continue"]').click();
    await click(gm.page, CENTER);
    await expect.poll(() => held(gm.page, ALLY)).toEqual(['immobilized']);
    await settled(gm.page, player.page);

    await gm.page.evaluate(async () => {
      const data = { ...game.scenes.active.toObject(), _id: undefined, name: 'Copie (essai)' };
      await Scene.create({ ...data, active: false });
    });
    await expect.poll(() => gm.page.evaluate(() => game.scenes.size)).toBe(2);
    await settled(gm.page, player.page);
    /** Par scène, les infusions du jeton piégeur. */
    const kept = () =>
      gm.page.evaluate(
        (id) =>
          game.scenes.contents.map((scene: any) => {
            const { actor } = scene.tokens.getName('Piégeur (essai)');
            const [infusion, ...others] = game.modules.get(id).api.infusions.by(actor);
            return {
              scene: scene.name as string,
              count: 1 + others.length,
              zone: !!infusion?.zone,
              name: infusion && (fromUuidSync(infusion.effect).name as string),
            };
          }),
        MODULE_ID,
      );
    await expect.poll(kept).toEqual([
      { scene: WORLD.scene, count: 1, zone: true, name: 'Piège (essai) (maintained) [2]' },
      { scene: 'Copie (essai)', count: 1, zone: false, name: 'Piège (essai) [2]' },
    ]);
    expect(await zones(gm.page)).toMatchObject([{ scene: WORLD.scene, linked: true }]);
    expect(await zones(gm.page)).toHaveLength(1);
    expect(await held(gm.page, ALLY)).toEqual(['immobilized']);
  });
});

test('Foundry 13 : aucune zone, la pose attend que le lieu soit dit', async ({ gm, player }) => {
  test.skip(V14, 'Foundry 14 place une zone');
  await automate(gm.page, 'auto');
  await give(gm.page, HERO, [TRAP]);
  await put(gm.page, ALLY, { x: 1000, y: 300 });
  await settled(gm.page, player.page);
  await use(player.page, HERO, 'essai-piege');
  await expect.poll(() => pending(gm.page)).toEqual([2]);
  await settled(player.page, gm.page);
  // Le lieu dit par son texte : l'infusion vit chez l'auteur, et ne colle personne.
  const request = await player.page.evaluate(
    ([id, name]) => {
      const actor = game.actors.getName(name);
      const pending: any = game.modules.get(id).api.infusions.pending(actor);
      const [[request, trace]] = Object.entries(pending) as [[string, any]];
      const { item, points } = trace as any;
      const into = { location: 'Devant la porte (essai)' };
      const data = {
        request,
        item,
        points,
        surge: 'ath',
        into,
        more: [],
        targets: [],
        test: false,
      };
      return game.modules
        .get(id)
        .api.rules.run({ rule: 'infusion.place', actor: actor.uuid, data });
    },
    [MODULE_ID, HERO] as const,
  );
  expect(request).toMatchObject({ phase: 'done' });
  await expect
    .poll(() => infusions(gm.page, HERO))
    .toMatchObject([
      { points: 2, location: 'Devant la porte (essai)', zone: false, name: 'Piège (essai) [2]' },
    ]);
  await walk(player.page, ALLY, { x: 1100, y: 300 });
  await settled(player.page, gm.page);
  expect(await statuses(gm.page, ALLY)).toEqual([]);
});
