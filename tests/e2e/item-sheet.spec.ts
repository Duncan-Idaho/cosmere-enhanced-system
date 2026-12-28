// La section du socle sur la fiche d'objet et dans la fenêtre d'effet, à la souris, en MJ et en joueur. Objets fictifs ;
// `brace` est l'identifiant de l'action du système. Ce que la section écrit est la donnée de docs/api.md.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const create = (page: Page, items: object[]) =>
  page.evaluate(
    async ({ character, items }) => {
      const created = await game.actors.getName(character).createEmbeddedDocuments('Item', items);
      return created.map((item: any) => item.uuid as string) as string[];
    },
    { character: WORLD.character, items },
  );

const action = (name: string, id: string, more: object = {}) => ({
  name,
  type: 'action',
  system: { id, activation: { type: 'utility', cost: { type: 'act', value: 1 } } },
  ...more,
});

const written = (page: Page, uuid: string) =>
  page.evaluate(
    ({ uuid, id }) => {
      const item = fromUuidSync(uuid);
      return {
        action: item.flags[id]?.action ?? null,
        effects: [...item.effects].map((effect: any) => ({
          name: effect.name as string,
          transfer: effect.transfer as boolean,
          apply: effect.flags[id]?.apply ?? null,
        })),
      };
    },
    { uuid, id: MODULE_ID },
  );

const source = (page: Page, uuid: string) =>
  page.evaluate((uuid) => JSON.stringify(fromUuidSync(uuid).toObject()), uuid);

async function openItem(page: Page, uuid: string): Promise<Locator> {
  const id = await page.evaluate(async (uuid) => {
    const { sheet } = fromUuidSync(uuid);
    await sheet.render(true);
    sheet.setPosition({ left: 0, top: 0, height: 900 });
    return sheet.id as string;
  }, uuid);
  const sheet = page.locator(`[id="${id}"]`);
  await sheet.locator('nav [data-tab="effects"]').first().click();
  return sheet;
}

const closeItem = (page: Page, uuid: string) =>
  page.evaluate((uuid) => fromUuidSync(uuid).sheet.close(), uuid);

async function addEntry(section: Locator, kind: string, status: string) {
  const row = section.locator('.ces-add-entry');
  await row.locator('[data-field="kind"]').selectOption(kind);
  await row.locator('[data-field="status"]').selectOption(status);
  const lines = section.locator('.ces-rule .ces-line');
  const before = await lines.count();
  await row.locator('button').click();
  await expect(lines).not.toHaveCount(before);
}

test('une action écrite à la souris : les mêmes données qu’en JSON, et le joueur les lit', async ({
  gm,
  player,
}) => {
  const [uuid] = await create(gm.page, [
    action('Essai', 'ces-banc-section', {
      effects: [{ _id: 'cesbanceffet0001', name: 'Élan', transfer: false }],
    }),
  ]);
  const sheet = await openItem(gm.page, uuid!);
  const section = sheet.locator('.ces-item');
  await expect(section.locator('.ces-source')).toHaveAttribute('data-source', 'none');

  await addEntry(section, 'has', 'prone');
  await addEntry(section, 'lacks', 'restrained');
  await addEntry(section, 'removeSelf', 'prone');
  const rank = section.locator('.ces-add-rank');
  await rank.locator('[data-field="skill"]').selectOption('med');
  await rank.locator('[data-field="min"]').fill('2');
  await rank.locator('button').click();
  await expect(section.locator('.ces-rule')).toContainText('2');
  const effect = section.locator('[data-effect="cesbanceffet0001"]');
  await effect.locator('[data-field="target"]').selectOption('self');
  await expect(section.locator('.ces-source')).toHaveAttribute('data-source', 'item');
  await expect.poll(async () => (await written(gm.page, uuid!)).effects[0]!.apply).not.toBeNull();
  await section.locator('[data-effect="cesbanceffet0001"] [data-field="on"]').selectOption('use');

  await expect
    .poll(() => written(gm.page, uuid!))
    .toEqual({
      action: {
        requires: {
          has: ['prone'],
          lacks: ['restrained'],
          skillRank: { skill: 'med', min: 2 },
        },
        removes: [{ status: 'prone', from: 'self' }],
      },
      effects: [{ name: 'Élan', transfer: false, apply: { target: 'self', on: 'use' } }],
    });

  // Retirer une ligne à la souris.
  const lines = section.locator('.ces-rule .ces-line');
  const count = await lines.count();
  await lines
    .filter({ hasText: /Restrained|Entravé/ })
    .locator('button')
    .click();
  await expect(lines).toHaveCount(count - 1);
  expect((await written(gm.page, uuid!)).action.requires.lacks).toBeUndefined();
  if (process.env.CES_SHOTS) await sheet.screenshot({ path: `${process.env.CES_SHOTS}/item.png` });
  await closeItem(gm.page, uuid!);

  // Le joueur lit la règle, sans rien pouvoir écrire.
  await settled(player.page);
  const seen = (await openItem(player.page, uuid!)).locator('.ces-item');
  await expect(seen.locator('.ces-rule .ces-line')).toHaveCount(count - 1);
  await expect(seen.locator('select, input, button')).toHaveCount(0);
  await closeItem(player.page, uuid!);
});

test('une règle héritée : montrée, remplacée pour cet objet, puis rendue', async ({
  gm,
  player,
}) => {
  const [uuid] = await create(gm.page, [action('Abri', 'brace')]);
  const before = await source(gm.page, uuid!);

  // Tout en manuel : ouvrir la fiche ne change rien.
  const seen = (await openItem(player.page, uuid!)).locator('.ces-item');
  await expect(seen.locator('.ces-source')).toHaveAttribute('data-source', 'builtin');
  await expect(seen.locator('.ces-rule .ces-line')).toHaveCount(1);
  await expect(seen.locator('button')).toHaveCount(0);
  await closeItem(player.page, uuid!);
  const sheet = await openItem(gm.page, uuid!);
  const section = sheet.locator('.ces-item');
  await settled(gm.page, player.page);
  expect(await source(gm.page, uuid!)).toBe(before);
  await expect(section.locator('.ces-add-entry')).toHaveCount(0);

  await section.locator('.ces-replace').click();
  await expect(section.locator('.ces-source')).toHaveAttribute('data-source', 'item');
  const copy = await written(gm.page, uuid!);
  expect(copy.action).toEqual({});
  expect(copy.effects).toEqual([
    expect.objectContaining({ transfer: false, apply: { target: 'self', on: 'use' } }),
  ]);
  // Ce qui est écrit dit la même chose que la liste intégrée.
  const found = await gm.page.evaluate(
    ({ id, uuid }) => game.modules.get(id).api.catalog.find(uuid),
    { id: MODULE_ID, uuid },
  );
  expect(found.from).toBe('item');
  expect(found.applies).toHaveLength(1);
  expect(found.applies[0]).toMatchObject({ status: 'braced', target: 'self', on: 'use' });

  // Et l'usage fait la même chose : en auto, Braced est posé par l'effet écrit.
  await gm.page.evaluate(
    async ({ id, uuid }) => {
      await game.settings.set(id, 'automation', { default: 'auto', rules: {} });
      await fromUuidSync(uuid).use({ configurable: false });
    },
    { id: MODULE_ID, uuid },
  );
  await expect
    .poll(() =>
      gm.page.evaluate((name) => game.actors.getName(name).statuses.has('braced'), WORLD.character),
    )
    .toBe(true);

  await section.locator('.ces-revert').click();
  await gm.page.locator('.application.dialog button[data-action="yes"]').click();
  await expect(section.locator('.ces-source')).toHaveAttribute('data-source', 'builtin');
  expect(await written(gm.page, uuid!)).toEqual({ action: null, effects: [] });
  await closeItem(gm.page, uuid!);
});

test('la fenêtre d’effet : un changement ajouté et retiré à la souris agit sur le personnage', async ({
  gm,
  player,
}) => {
  const id = await gm.page.evaluate(async (name) => {
    const [effect] = await game.actors
      .getName(name)
      .createEmbeddedDocuments('ActiveEffect', [{ name: 'Essai de vitesse' }]);
    await effect.sheet.render(true);
    effect.sheet.setPosition({ left: 0, top: 0 });
    return { sheet: effect.sheet.id as string, effect: effect.id as string };
  }, WORLD.character);
  const data = () =>
    player.page.evaluate(
      ({ name, id }) => game.actors.getName(name).flags[id]?.speed.walk.movement as string,
      { name: WORLD.character, id: MODULE_ID },
    );
  const frame = gm.page.locator(`[id="${id.sheet}"]`);
  await frame.locator('[data-action="tab"][data-tab="details"]').click();
  await frame.locator('[name="name"]').fill('Jambe lourde');
  await frame.locator('[data-action="tab"][data-tab="changes"]').click();
  const section = frame.locator('.ces-effect');
  await section.locator('[data-field="change"]').selectOption('speed');
  await section.locator('[data-field="speed"]').selectOption('none');
  await section.locator('.ces-add-change').click();

  await expect(section.locator('.ces-rule .ces-line')).toHaveCount(1);
  await expect.poll(data).toBe('none');
  if (process.env.CES_SHOTS)
    await frame.screenshot({ path: `${process.env.CES_SHOTS}/effect.png` });
  // Le nom saisi dans la fenêtre est enregistré avec.
  expect(
    await gm.page.evaluate(
      ({ name, effect }) => game.actors.getName(name).effects.get(effect).name,
      { name: WORLD.character, effect: id.effect },
    ),
  ).toBe('Jambe lourde');

  // Le joueur, propriétaire du personnage, lit le changement sans pouvoir l'écrire par la section.
  await settled(player.page);
  const theirs = await player.page.evaluate(
    async ({ name, effect }) => {
      const { sheet } = game.actors.getName(name).effects.get(effect);
      await sheet.render(true);
      return sheet.id as string;
    },
    { name: WORLD.character, effect: id.effect },
  );
  const read = player.page.locator(`[id="${theirs}"]`);
  await read.locator('[data-action="tab"][data-tab="changes"]').click();
  await expect(read.locator('.ces-effect .ces-line')).toHaveCount(1);
  await expect(read.locator('.ces-effect').locator('select, input, button')).toHaveCount(0);
  await player.page.evaluate(
    ({ name, effect }) => game.actors.getName(name).effects.get(effect).sheet.close(),
    { name: WORLD.character, effect: id.effect },
  );

  await section.locator('.ces-rule .ces-line button').click();
  await expect(section.locator('.ces-rule .ces-line')).toHaveCount(0);
  await expect.poll(data).toBe('normal');
  await gm.page.evaluate(
    ({ name, effect }) => game.actors.getName(name).effects.get(effect).sheet.close(),
    { name: WORLD.character, effect: id.effect },
  );
});

test('le réglage des greffes coupe les sections, et les rend', async ({ gm }) => {
  const [uuid] = await create(gm.page, [action('Abri', 'brace')]);
  const sheet = await openItem(gm.page, uuid!);
  await expect(sheet.locator('.ces-item')).toHaveCount(1);
  const set = (value: boolean) =>
    gm.page.evaluate(({ id, value }) => game.settings.set(id, 'sheet', value), {
      id: MODULE_ID,
      value,
    });
  await set(false);
  await expect(sheet.locator('.ces-item')).toHaveCount(0);
  await set(true);
  await expect(sheet.locator('.ces-item')).toHaveCount(1);
  await closeItem(gm.page, uuid!);
});
