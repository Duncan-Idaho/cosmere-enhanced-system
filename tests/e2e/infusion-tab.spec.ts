// L'onglet « Infusion » de la fenêtre d'effet (#140) : corriger une infusion, en créer une à la main, à la souris ; le
// joueur la lit sans rien pouvoir écrire.
import type { Locator, Page } from '@playwright/test';
import { ALLY, FOE, HERO, seat } from './combat';
import { tidy } from './created';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { answer, automate, idOf, infuse, invest, invested, points, windowOf } from './upkeep';
import { MODULE_ID } from './world';

const tabIn = (window: Locator) => window.locator('.ces-infusion-tab');
const field = (window: Locator, name: string) => tabIn(window).locator(`[data-field="${name}"]`);
const save = async (window: Locator) => {
  await window.locator('button[type="submit"]').click();
  await expect(window).toHaveCount(0);
};

async function openSheet(page: Page, name: string): Promise<Locator> {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    sheet.setPosition({ left: 0, top: 0, height: 900 });
    return sheet.id as string;
  }, name);
  const sheet = page.locator(`[id="${id}"]`);
  await sheet.locator('nav [data-tab="effects"]').first().click();
  return sheet;
}
const closeAll = (page: Page) =>
  page.evaluate(async () => {
    for (const app of [...(globalThis as any).foundry.applications.instances.values()]) {
      if (['Actor', 'ActiveEffect'].includes(app.document?.documentName)) await app.close();
    }
  });

/** La fenêtre de l'effet, par son UUID, à droite de la fiche. */
async function openEffect(page: Page, uuid: string): Promise<Locator> {
  const id = await page.evaluate(async (uuid) => {
    const { sheet } = fromUuidSync(uuid);
    await sheet.render({ force: true });
    return sheet.id as string;
  }, uuid);
  return page.locator(`[id="${id}"]`);
}
const showTab = (window: Locator, name = 'ces-infusion') =>
  window.locator(`nav [data-tab="${name}"]`).click();

/** Ouvre une infusion par sa ligne, dans la liste de l'auteur. */
async function openRow(page: Page, sheet: Locator, surge: string): Promise<Locator> {
  const row = sheet.locator(`.ces-infusion[data-infusion="${await idOf(page, surge)}"]`);
  await row.locator('.ces-open').click();
  const window = page.locator('.application.active-effect-config');
  await expect(tabIn(window)).toBeVisible();
  return window;
}

const effectAt = (page: Page, uuid: string) =>
  page.evaluate(
    ([uuid, id]) => {
      const effect = fromUuidSync(uuid);
      return (
        effect && {
          name: effect.name as string,
          transfer: effect.transfer as boolean,
          statuses: [...effect.statuses] as string[],
          changes: (effect.system?.changes ?? effect.changes ?? []).map(
            (change: any) => change.key as string,
          ) as string[],
          infusion: effect.flags[id]?.infusion ?? null,
        }
      );
    },
    [uuid, MODULE_ID] as const,
  );

const uuidOf = (page: Page, surge: string) =>
  page.evaluate(
    ([id, hero, surge]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(hero))
        .find((each: any) => each.surge === surge).effect as string,
    [MODULE_ID, HERO, surge] as const,
  );

/** Les annonces d'infusion que cette page reçoit, depuis l'appel. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    if (g.__changes) Hooks.off(`${id}.infusionChange`, g.__changes.hook);
    const seen: object[] = [];
    const hook = Hooks.on(`${id}.infusionChange`, ({ change, before, after, delta }: any) =>
      seen.push({ change, delta, before: before?.points, after: after?.points }),
    );
    g.__changes = { seen, hook };
  }, MODULE_ID);
const heard = (page: Page) =>
  page.evaluate(() => (globalThis as any).__changes.seen as Record<string, unknown>[]);

/** Un effet ordinaire, sur un personnage ou dans un objet de son inventaire. */
const ordinary = (page: Page, name: string, item = false) =>
  page.evaluate(
    async ([name, item]) => {
      const actor = game.actors.getName(name);
      const data = { name: 'Essai à la main [7]', img: 'icons/svg/aura.svg', statuses: ['slowed'] };
      if (!item) {
        const _id = 'cesbanceffet0140';
        const [made] = await actor.createEmbeddedDocuments('ActiveEffect', [{ ...data, _id }], {
          keepId: true,
        });
        return made.uuid as string;
      }
      const effects = [{ name: 'Essai à la main', img: 'icons/svg/aura.svg', transfer: true }];
      const [made] = await actor.createEmbeddedDocuments('Item', [
        { name: 'Épée d’essai', type: 'weapon', effects },
      ]);
      return made.effects.contents[0].uuid as string;
    },
    [name, item] as const,
  );

/** Remplit « En faire une infusion » et clique. */
async function create(page: Page, uuid: string, surge: string, amount: number | null) {
  const window = await openEffect(page, uuid);
  await showTab(window);
  await field(window, 'author').selectOption(
    await page.evaluate((name) => game.actors.getName(name).uuid as string, HERO),
  );
  await field(window, 'surge').selectOption(surge);
  if (amount === null) await expect(field(window, 'points')).toBeHidden();
  else await field(window, 'points').fill(String(amount));
  return window;
}
const confirm = async (window: Locator) => {
  await tabIn(window).locator('.ces-create-infusion').click();
  await expect(tabIn(window).locator('.ces-create-infusion')).toHaveCount(0);
};

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) await closeAll(page);
  await tidy(gm, player);
});

test('corriger les points et la cadence : tout suit, l’investiture ne bouge pas, et ce qui est changé survit', async ({
  gm,
  player,
}, info) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 4);
  await infuse(gm.page, 'agi', ALLY, 3);
  const uuid = await uuidOf(gm.page, 'agi');
  await settled(gm.page, player.page);
  await listen(player.page);
  const hero = await openSheet(gm.page, HERO);

  const window = await openRow(gm.page, hero, 'agi');
  await window.screenshot({ path: info.outputPath('corriger.png') });
  await expect(tabIn(window)).toContainText('Agility');
  await expect(tabIn(window)).toContainText(HERO);
  await field(window, 'points').fill('5');
  await save(window);
  await expect.poll(() => points(player.page)).toEqual({ agi: 5 });
  expect((await effectAt(gm.page, uuid))!.name).toBe('Infusion [5]');
  await expect(hero.locator('.ces-infusion')).toContainText('5');
  expect(await invested(gm.page)).toBe(4);
  await expect
    .poll(() => heard(player.page))
    .toEqual([{ change: 'points', delta: 2, before: 3, after: 5 }]);
  const ally = await openSheet(player.page, ALLY);
  await expect(ally.locator('.ces-note')).toContainText('5 Investiture');
  await closeAll(player.page);

  // États, changements et nom, avec les points : une seule fenêtre, et la saisie ne se perd pas d'un onglet à l'autre.
  const again = await openRow(gm.page, hero, 'agi');
  await field(again, 'points').fill('4');
  await field(again, 'ranks').selectOption('ath');
  await field(again, 'units').selectOption('minutes');
  await showTab(again, 'changes');
  const section = again.locator('.ces-effect');
  await section.locator('[data-field="change"]').selectOption('speed');
  await section.locator('[data-field="speed"]').selectOption('none');
  await section.locator('.ces-add-change').click();
  await expect(section.locator('.ces-rule .ces-line')).toHaveCount(1);
  await expect.poll(() => points(gm.page)).toEqual({ agi: 4 });
  await showTab(again);
  await expect(field(again, 'ranks')).toHaveValue('ath');
  await expect(field(again, 'every')).toBeHidden();
  await field(again, 'ranks').selectOption('');
  await field(again, 'every').fill('1');
  await field(again, 'units').selectOption('rounds');
  await again.locator('[name="name"]').fill('Entrave de Kal [4]');
  await save(again);
  await expect
    .poll(async () => (await effectAt(gm.page, uuid))!.infusion.upkeep)
    .toEqual({ every: 1, units: 'rounds' });
  await gm.page.evaluate((uuid) => fromUuidSync(uuid).update({ statuses: ['slowed'] }), uuid);

  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await expect(windowOf(player.page)).toHaveCount(1);
  await answer(player.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({ agi: 3 });
  await gm.page.evaluate(
    async ([id, mine]) => game.modules.get(id).api.infusions.reinfuse(mine, 2),
    [MODULE_ID, await idOf(gm.page, 'agi')] as const,
  );
  await expect.poll(() => points(gm.page)).toEqual({ agi: 5 });
  expect(await effectAt(gm.page, uuid)).toMatchObject({
    name: 'Entrave de Kal [5]',
    statuses: ['slowed'],
    changes: [`flags.${MODULE_ID}.speed`],
  });
});

test('0 point : dit dans la fenêtre, l’infusion finit sans rien rendre ; une valeur illisible n’enregistre rien', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 4);
  await infuse(gm.page, 'agi', ALLY, 3);
  const hero = await openSheet(gm.page, HERO);
  const window = await openRow(gm.page, hero, 'agi');
  await expect(tabIn(window)).toContainText('At 0, the infusion ends');
  await field(window, 'points').fill('');
  await showTab(window, 'details');
  await window.locator('button[type="submit"]').click();
  // Foundry montre le champ à corriger.
  await expect(tabIn(window)).toBeVisible();
  expect(await points(gm.page)).toEqual({ agi: 3 });
  await listen(player.page);
  await field(window, 'points').fill('0');
  await save(window);
  await expect.poll(() => points(gm.page)).toEqual({});
  await expect
    .poll(() => heard(player.page))
    .toEqual([{ change: 'ended', delta: -3, before: 3, after: undefined }]);
  expect(await invested(gm.page)).toBe(4);
  await expect(hero.locator('.ces-infusion')).toHaveCount(0);
});

test('créée à la main sur un personnage, dans un objet et sur soi, elle vit et finit comme une autre', async ({
  gm,
  player,
}, info) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 4);
  const onFoe = await ordinary(gm.page, FOE);
  const inItem = await ordinary(gm.page, HERO, true);
  const onSelf = await ordinary(gm.page, HERO);
  await listen(player.page);

  const foe = await create(gm.page, onFoe, 'agi', 2);
  await foe.screenshot({ path: info.outputPath('creer.png') });
  // Un nom saisi dans la fenêtre est gardé.
  await foe.locator('[name="name"]').fill('Liens [9]');
  await confirm(foe);
  await foe.screenshot({ path: info.outputPath('creee.png') });
  await save(foe);
  const item = await create(gm.page, inItem, 'ath', 3);
  await confirm(item);
  await save(item);
  const self = await create(gm.page, onSelf, 'dis', null);
  await self.screenshot({ path: info.outputPath('sur-soi.png') });
  await confirm(self);
  await save(self);

  await expect.poll(() => points(player.page)).toEqual({ agi: 2, ath: 3, dis: null });
  expect((await heard(player.page)).map(({ change, delta }) => [change, delta])).toEqual([
    ['infused', 2],
    ['infused', 3],
    ['infused', 0],
  ]);
  expect(await invested(gm.page)).toBe(4);
  expect(await effectAt(gm.page, onFoe)).toMatchObject({
    name: 'Liens [2]',
    statuses: ['slowed'],
    infusion: { target: 'character' },
  });
  expect(await effectAt(gm.page, inItem)).toMatchObject({
    name: 'Essai à la main [3]',
    transfer: true,
    infusion: { target: 'item' },
  });
  expect((await effectAt(gm.page, onSelf))!.infusion).toMatchObject({
    target: 'self',
    points: null,
  });

  await reload(gm.page);
  await reload(player.page);
  await settled(gm.page, player.page);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await answer(player.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({ agi: 1, ath: 2, dis: null });
  await expect.poll(() => invested(gm.page)).toBe(3);

  const act = async (gesture: string, surge: string, amount?: number) =>
    gm.page.evaluate(
      async ([id, mine, gesture, amount]) => {
        const result = await game.modules.get(id).api.infusions[gesture](mine, amount);
        if (!result.ok) throw new Error(result.refused);
      },
      [MODULE_ID, await idOf(gm.page, surge), gesture, amount] as const,
    );
  await act('reinfuse', 'agi', 2);
  await act('recover', 'ath', 1);
  expect(await points(gm.page)).toEqual({ agi: 3, ath: 1, dis: null });
  expect(await invested(gm.page)).toBe(2);
  await act('end', 'agi');
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await answer(player.page, combat, { stop: true });
  await expect.poll(() => points(gm.page)).toEqual({});
  for (const uuid of [onFoe, inItem, onSelf]) expect(await effectAt(gm.page, uuid)).toBeNull();
  // L'objet, lui, reste.
  expect(
    await gm.page.evaluate(
      (name) => !!game.actors.getName(name).items.getName('Épée d’essai'),
      HERO,
    ),
  ).toBe(true);
});

test('un identifiant écrit par une macro : l’effet entre dans la liste de son auteur', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  const uuid = await ordinary(gm.page, FOE);
  await listen(player.page);
  await gm.page.evaluate(
    ([id, uuid, hero]) =>
      fromUuidSync(uuid).update({
        [`flags.${id}.infusion`]: {
          id: 'macro00000000140',
          author: game.actors.getName(hero).uuid,
          surge: 'agi',
          target: 'character',
          points: 2,
          upkeep: {},
          progress: 0,
          last: null,
        },
      }),
    [MODULE_ID, uuid, HERO] as const,
  );
  await expect.poll(() => points(player.page)).toEqual({ agi: 2 });
  expect(await heard(player.page)).toMatchObject([{ change: 'infused', delta: 2 }]);
});

test('une cible en plus renvoie à l’infusion d’origine, et la durée finit l’infusion en Foundry 14', async ({
  gm,
  player,
}, info) => {
  await automate(gm.page, 'auto');
  await infuse(gm.page, 'agi', ALLY, 3);
  await gm.page.evaluate(
    async ([id, hero, foe, parent]) => {
      const target = game.actors.getName(foe);
      await game.modules
        .get(id)
        .api.infusions.infuse(game.actors.getName(hero), { surge: 'dec', parent, into: target });
    },
    [MODULE_ID, HERO, FOE, await idOf(gm.page, 'agi')] as const,
  );
  const origin = await uuidOf(gm.page, 'agi');
  const child = await uuidOf(gm.page, 'dec');
  const window = await openEffect(gm.page, child);
  await showTab(window);
  await expect(field(window, 'points')).toHaveCount(0);
  await expect(field(window, 'every')).toHaveCount(0);
  await window.screenshot({ path: info.outputPath('cible-en-plus.png') });
  await tabIn(window).locator('.ces-open').click();
  const id = await gm.page.evaluate((uuid) => fromUuidSync(uuid).sheet.id as string, origin);
  const first = gm.page.locator(`[id="${id}"]`);
  await expect(field(first, 'points')).toHaveValue('3');
  await field(first, 'points').fill('5');
  await save(first);
  await expect.poll(async () => (await effectAt(gm.page, child))!.name).toBe('Infusion [5]');
  await expect(tabIn(window)).toContainText('5');
  await save(window);

  const v14 = await gm.page.evaluate(() => game.release.generation >= 14);
  const timed = await openEffect(gm.page, origin);
  await showTab(timed);
  await expect(tabIn(timed)).toContainText(v14 ? 'whichever comes first' : 'only displayed');
  await showTab(timed, 'duration');
  await timed.locator(`[name="duration.${v14 ? 'value' : 'seconds'}"]`).fill('10');
  if (v14) await timed.locator('[name="duration.units"]').selectOption('seconds');
  await save(timed);
  await listen(player.page);
  await gm.page.evaluate(() => game.time.advance(60));
  await settled(gm.page, player.page);
  // Finie avec ses points : la cible en plus n'en hérite pas.
  if (v14) {
    await expect.poll(() => points(gm.page)).toEqual({});
    expect(await heard(player.page)).toContainEqual({
      change: 'ended',
      delta: -5,
      before: 5,
      after: undefined,
    });
  } else expect(await points(gm.page)).toEqual({ agi: 5, dec: null });
});

test('le joueur lit l’onglet sans rien pouvoir écrire, et n’y apprend pas l’auteur caché', async ({
  gm,
  player,
}, info) => {
  await automate(gm.page, 'auto');
  await infuse(gm.page, 'agi', ALLY, 3);
  await infuse(gm.page, 'ath', FOE, 2);
  const secret = await gm.page.evaluate(
    async ([id, hero, foe]) => {
      const into = game.actors.getName(hero);
      const author = game.actors.getName(foe);
      const options = { surge: 'dec', points: 2, into };
      return (await game.modules.get(id).api.infusions.infuse(author, options)).change.after
        .effect as string;
    },
    [MODULE_ID, HERO, FOE] as const,
  );
  const plain = await ordinary(gm.page, ALLY);
  await settled(gm.page, player.page);
  const { page } = player;

  const hero = await openSheet(page, HERO);
  const window = await openRow(page, hero, 'agi');
  await expect(tabIn(window)).toContainText(HERO);
  await expect(tabIn(window).locator('input, select, button')).toHaveCount(0);
  await window.screenshot({ path: info.outputPath('joueur.png') });
  await window.locator('[data-action="close"]').first().click();
  // Celle posée sur l'adversaire, dont le joueur ne lit pas la fiche.
  const row = hero.locator(`.ces-infusion[data-infusion="${await idOf(page, 'ath')}"]`);
  await expect(row).toHaveCount(1);
  await expect(row.locator('.ces-open')).toHaveCount(0);

  const hidden = await openEffect(page, secret);
  await showTab(hidden);
  await expect(tabIn(hidden)).toContainText('2');
  await expect(tabIn(hidden)).not.toContainText(FOE);
  await hidden.locator('[data-action="close"]').first().click();

  const common = await openEffect(page, plain);
  await expect(common.locator('nav [data-tab="details"]')).toHaveCount(1);
  await expect(common.locator('[data-tab="ces-infusion"]')).toHaveCount(0);

  // Le réglage coupe l'onglet, même ouvert.
  const mine = await openRow(gm.page, await openSheet(gm.page, HERO), 'agi');
  await gm.page.evaluate((id) => game.settings.set(id, 'sheet', false), MODULE_ID);
  await expect(mine.locator('[data-tab="ces-infusion"]')).toHaveCount(0);
  await expect(mine.locator('.tab[data-tab="details"]')).toHaveClass(/active/);
});

const newEffect = (sheet: Locator) => sheet.locator('.ces-new-effect');

test('le MJ crée un effet depuis la fiche, puis en fait une infusion ; un joueur n’a pas le bouton', async ({
  gm,
  player,
}, info) => {
  await invest(gm.page, 4);
  for (const name of [HERO, FOE]) {
    const sheet = await openSheet(gm.page, name);
    await newEffect(sheet).scrollIntoViewIfNeeded();
    await sheet.screenshot({ path: info.outputPath(`bouton-${name}.png`) });
    await newEffect(sheet).click();
    const window = gm.page.locator('.application.active-effect-config');
    await expect(window).toBeVisible();
    await window.screenshot({ path: info.outputPath(`fenetre-${name}.png`) });
    // Un seul effet, ordinaire, sur le personnage.
    const made = await gm.page.evaluate(
      (name) =>
        [...game.actors.getName(name).effects].map((each: any) => ({
          uuid: each.uuid as string,
          flags: Object.keys(each.flags),
        })),
      name,
    );
    expect(made).toEqual([{ uuid: expect.any(String), flags: [] }]);

    await showTab(window);
    await field(window, 'author').selectOption(
      await gm.page.evaluate((name) => game.actors.getName(name).uuid as string, HERO),
    );
    await field(window, 'surge').selectOption(name === HERO ? 'agi' : 'dis');
    // Chez l'auteur lui-même, sur soi : sans points.
    if (name === HERO) await expect(field(window, 'points')).toBeHidden();
    else await field(window, 'points').fill('2');
    await confirm(window);
    await expect.poll(async () => !!(await effectAt(gm.page, made[0]!.uuid))!.infusion).toBe(true);
    await closeAll(gm.page);
  }
  expect(await points(gm.page)).toEqual({ agi: null, dis: 2 });
  await settled(gm.page, player.page);

  const own = await openSheet(player.page, HERO);
  await expect(own.locator('app-actor-effects-list').first()).toBeVisible();
  await expect(newEffect(own)).toHaveCount(0);
  await closeAll(player.page);

  // Le réglage des ajouts à la fiche le coupe, fiche ouverte.
  const sheet = await openSheet(gm.page, HERO);
  await expect(newEffect(sheet)).toHaveCount(1);
  await gm.page.evaluate((id) => game.settings.set(id, 'sheet', false), MODULE_ID);
  await expect(newEffect(sheet)).toHaveCount(0);
  await gm.page.evaluate((id) => game.settings.set(id, 'sheet', true), MODULE_ID);
  await expect(newEffect(sheet)).toHaveCount(1);
});
