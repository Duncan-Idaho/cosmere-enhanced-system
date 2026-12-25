// La fin de scène : le bouton des outils de jeton, à la souris. Le MJ seul le voit ; sans sélection il lève les états
// de la scène active et des personnages des joueurs, avec sélection ceux des jetons choisis.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD, away: 'Absent d’essai', other: 'Adversaire sans jeton' };

const button = (page: Page) => page.locator('#scene-controls button[data-tool="ces-scene-end"]');

/** Les états posés sur le personnage et portés par ses objets, triés. */
const statuses = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      [...game.actors.getName(name).allApplicableEffects()]
        .filter((effect: any) => effect.active)
        .flatMap((effect: any) => [...effect.statuses] as string[])
        .sort(),
    name,
  );

/**
 * Deux personnages sans jeton (l'un à un joueur, l'autre à personne), et sur chacun des états de scène, un état qui
 * reste, un effet qui finit avec la scène et un objet qui porte Focused.
 */
const prepare = (gm: Page) =>
  gm.evaluate(async ({ id, ...names }) => {
    const player = game.users.getName(names.player);
    await Actor.create({
      name: names.away,
      type: 'character',
      ownership: { default: 0, [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    });
    await Actor.create({ name: names.other, type: 'adversary' });
    const { states } = game.modules.get(id).api;
    for (const name of [names.character, names.adversary, names.away, names.other]) {
      const actor = game.actors.getName(name);
      for (const status of ['empowered', 'determined', 'focused', 'prone']) {
        await states.apply(actor, status);
      }
      await states.apply(actor, 'enhanced', {
        value: { attribute: 'str', amount: 1 },
        duration: { value: null, expiry: `${id}.sceneEnd` },
      });
    }
    const actor = game.actors.getName(names.character);
    const [item] = await actor.createEmbeddedDocuments('Item', [
      { name: 'Objet d’essai', type: 'equipment' },
    ]);
    // Un effet à un seul état : le système demande son identifiant à la création.
    await item.createEmbeddedDocuments(
      'ActiveEffect',
      [
        {
          _id: foundry.utils.randomID(),
          name: 'Concentré par objet',
          transfer: true,
          statuses: ['focused'],
        },
      ],
      { keepId: true },
    );
  }, names);

const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__heard = [];
    g.__hook = Hooks.on(`${id}.stateChange`, (change: any) => g.__heard.push(change));
  }, MODULE_ID);

/** Les annonces de fin de scène entendues chez ce client. */
const listenEnd = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__ends = [];
    Hooks.once(`${id}.sceneEnd`, (event: any) => g.__ends.push(event));
  }, MODULE_ID);

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) {
    await page.evaluate((id) => {
      const g = globalThis as any;
      if (g.__hook) Hooks.off(`${id}.stateChange`, g.__hook);
      delete g.__hook;
    }, MODULE_ID);
  }
});

const UNTOUCHED = ['determined', 'empowered', 'enhanced', 'focused', 'prone'];
/** Ce qui reste d'eux après la fin de scène. */
const LEFT = ['determined', 'focused', 'prone'];

test('le MJ voit le bouton, le joueur non, et ne peut pas mettre fin à la scène', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await settled(gm.page, player.page);
  await expect(button(gm.page)).toBeVisible();
  await expect(button(player.page)).toHaveCount(0);

  const refused = await player.page.evaluate(
    async ({ id, name }) => {
      const api = game.modules.get(id).api;
      const own = game.actors.getName(name);
      return [await api.scene.end(), await api.scene.end([own])];
    },
    { id: MODULE_ID, name: WORLD.character },
  );
  expect(refused).toEqual([null, null]);
  await settled(gm.page, player.page);
  expect(await statuses(gm.page, WORLD.character)).toEqual([...UNTOUCHED, 'focused'].sort());
});

test('sans sélection : la scène active et les personnages des joueurs, chaque retrait annoncé', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await settled(gm.page, player.page);
  const messages = await gm.page.evaluate(() => game.messages.size as number);
  await listen(player.page);
  await listenEnd(gm.page);

  await button(gm.page).click();
  await expect.poll(() => statuses(gm.page, names.away)).toEqual(LEFT);
  await settled(gm.page, player.page);

  // L'objet garde son Focused ; l'adversaire sans jeton n'est pas visé.
  expect(await statuses(gm.page, WORLD.character)).toEqual([...LEFT, 'focused'].sort());
  expect(await statuses(gm.page, WORLD.adversary)).toEqual(LEFT);
  expect(await statuses(gm.page, names.other)).toEqual(UNTOUCHED);
  expect(await gm.page.evaluate(() => game.messages.size as number)).toBe(messages);

  const heard = await player.page.evaluate(
    (name) =>
      (globalThis as any).__heard
        .filter((change: any) => fromUuidSync(change.actor).name === name)
        .map(({ status, reason }: any) => `${status} ${reason.rule}`)
        .sort(),
    names.away,
  );
  expect(heard).toEqual(['empowered', 'enhanced'].map((status) => `${status} scene.end`));

  // Annoncée aux modules, avec les personnages visés et ce qui a été levé.
  const announced = await gm.page.evaluate(() =>
    (globalThis as any).__ends.map((event: any) => ({
      actors: event.actors.map((uuid: string) => (fromUuidSync(uuid) as any).name),
      lifted: event.changes.length > 0,
    })),
  );
  expect(announced).toEqual([{ actors: expect.arrayContaining([names.away]), lifted: true }]);

  // Même quand il n'y a plus rien à lever : d'autres règles que les états peuvent en dépendre.
  await listenEnd(gm.page);
  await gm.page.evaluate((id) => game.modules.get(id).api.scene.end(), MODULE_ID);
  expect(await gm.page.evaluate(() => (globalThis as any).__ends[0].changes)).toEqual([]);

  // Un état de scène retiré peut être remis.
  await gm.page.evaluate(
    async ({ id, name }) => {
      const actor = game.actors.getName(name);
      const api = game.modules.get(id).api;
      await api.states.apply(actor, 'empowered');
      const [change] = await api.scene.end([actor]);
      await api.states.restore(change.undo);
    },
    { id: MODULE_ID, name: names.away },
  );
  expect(await statuses(gm.page, names.away)).toEqual([...LEFT, 'empowered'].sort());
});

test('avec une sélection : les jetons choisis seulement', async ({ gm, player }) => {
  await prepare(gm.page);
  const point = await gm.page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((token: any) => token.name === name);
    return canvas.clientCoordinatesFromCanvas(token.center);
  }, WORLD.adversary);
  await gm.page.mouse.click(point.x, point.y);
  await expect
    .poll(() => gm.page.evaluate(() => canvas.tokens.controlled.map((t: any) => t.name)))
    .toEqual([WORLD.adversary]);

  await button(gm.page).click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toEqual(LEFT);
  await settled(gm.page, player.page);
  expect(await statuses(gm.page, names.away)).toEqual(UNTOUCHED);
  expect(await statuses(gm.page, WORLD.character)).toEqual([...UNTOUCHED, 'focused'].sort());
});
