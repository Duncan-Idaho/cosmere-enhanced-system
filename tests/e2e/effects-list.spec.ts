// La liste d'effets de la fiche du système, complétée (#139) : les infusions et les effets à durée que porte le
// personnage, avec les gestes et la recherche du système, chez le MJ et chez le joueur.
import type { Locator, Page } from '@playwright/test';
import { ALLY, FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { tidy } from './created';
import { automate, infuse, invest, points } from './upkeep';
import { MODULE_ID } from './world';

type List = 'temporary' | 'passive' | 'inactive';
const LISTS: List[] = ['temporary', 'passive', 'inactive'];

async function open(page: Page, name: string): Promise<Locator> {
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

const close = (page: Page, name: string) =>
  page.evaluate((name) => game.actors.getName(name).sheet.close(), name);

const list = (sheet: Locator, type: List) =>
  sheet.locator('app-actor-effects-list').nth(LISTS.indexOf(type));

/** Les lignes d'une liste : nom, source, note. */
const rows = (sheet: Locator, type: List) =>
  list(sheet, type)
    .locator('.item.effect')
    .evaluateAll((items) =>
      items.map((item) => {
        const text = (selector: string) => item.querySelector(selector)?.textContent?.trim() ?? '';
        return [text('.name > span'), text('.source'), text('.ces-note')].join(' | ');
      }),
    );

const add = (gm: Page, name: string, effects: object[]) =>
  gm.evaluate(
    ([name, effects]) => game.actors.getName(name).createEmbeddedDocuments('ActiveEffect', effects),
    [name, effects] as const,
  );

const search = async (sheet: Locator, text: string) =>
  sheet.locator('#effects-search input').fill(text);

/** Une épée infusée, dans l'inventaire du personnage. */
const infuseItem = (gm: Page) =>
  gm.evaluate(
    async ([id, hero]) => {
      const actor = game.actors.getName(hero);
      const [item] = await actor.createEmbeddedDocuments('Item', [
        { name: 'Épée d’essai', type: 'weapon' },
      ]);
      await game.modules
        .get(id)
        .api.infusions.infuse(actor, { surge: 'ath', points: 2, into: item.uuid });
    },
    [MODULE_ID, HERO] as const,
  );

test.afterEach(({ gm, player }) => tidy(gm, player));

test('chaque infusion et chaque durée est dans « Temporary », à jour, une seule fois', async ({
  gm,
  player,
}, info) => {
  // Les infusions ne se dépensent pas au tour : seul l'usage d'une action agit d'office.
  await gm.page.evaluate(
    (id) =>
      game.settings.set(id, 'automation', { default: 'manual', rules: { 'action.use': 'auto' } }),
    MODULE_ID,
  );
  await invest(gm.page, 5);
  await infuse(gm.page, 'agi', ALLY, 2);
  await infuse(gm.page, 'dis', FOE, 3);
  await infuse(gm.page, 'dec', 'self');
  await infuseItem(gm.page);
  await add(gm.page, HERO, [
    { name: 'Bénédiction d’essai', img: 'icons/svg/aura.svg' },
    { name: 'Coupé d’essai', img: 'icons/svg/aura.svg', disabled: true },
  ]);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  // « Se relever » pose la vitesse −5 ; la même, rangée dans l'action, n'est pas une deuxième ligne.
  await gm.page.evaluate(
    async ([id, hero]) => {
      const actor = game.actors.getName(hero);
      const documents = await game.packs.get(`${id}.actions`).getDocuments();
      const [item] = await actor.createEmbeddedDocuments('Item', [
        documents.find((each: any) => each.system.id === 'ces-stand-up').toObject(),
      ]);
      await actor.toggleStatusEffect('prone', { active: true });
      await actor.useItem(item);
    },
    [MODULE_ID, HERO] as const,
  );
  const plain = (page: Page) =>
    page.evaluate((name) => game.actors.getName(name).statuses.has('prone') as boolean, HERO);
  await expect.poll(() => plain(gm.page)).toBe(false);
  await gm.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('surprised', { active: true }),
    HERO,
  );
  await settled(gm.page, player.page);

  for (const { page, utilisateur } of [gm, player]) {
    const hero = await open(page, HERO);
    const temporary = await rows(hero, 'temporary');
    await hero.screenshot({ path: info.outputPath(`${utilisateur}-hero.png`) });
    expect(temporary).toHaveLength(3);
    expect(temporary[0]).toMatch(/^Infusion \| Personnage d’essai \| .+ · .*own Investiture$/);
    expect(temporary[1]).toMatch(/\| Stand Up \| $/);
    expect(temporary[2]).toBe(
      'Infusion [2] | Épée d’essai | Athletics · 2 Investiture · by Personnage d’essai',
    );
    expect(await rows(hero, 'passive')).toEqual(['Bénédiction d’essai | Personnage d’essai | ']);
    expect(await rows(hero, 'inactive')).toEqual(['Coupé d’essai | Personnage d’essai | ']);

    // Sans la casse, et la liste seule se redessine.
    await search(hero, 'béné');
    await expect.poll(() => rows(hero, 'temporary')).toEqual([]);
    expect(await rows(hero, 'passive')).toHaveLength(1);
    await search(hero, 'infusion');
    await expect.poll(() => rows(hero, 'temporary')).toHaveLength(2);
    expect((await rows(hero, 'temporary'))[1]).toContain('by Personnage d’essai');
    await search(hero, '');
    await expect.poll(() => rows(hero, 'temporary')).toHaveLength(3);
    await close(page, HERO);

    const ally = await open(page, ALLY);
    const before = (await points(gm.page)).agi!;
    const row = (value: number) =>
      `Infusion [${value}] | Allié d’essai | Agility · ${value} Investiture · by Personnage d’essai`;
    await expect.poll(() => rows(ally, 'temporary')).toEqual([row(before)]);
    await gm.page.evaluate(
      async ([id, hero]) => {
        const { infusions } = game.modules.get(id).api;
        const actor = game.actors.getName(hero);
        await infusions.reinfuse(
          infusions.by(actor).find((each: any) => each.surge === 'agi').id,
          1,
        );
      },
      [MODULE_ID, HERO] as const,
    );
    await expect.poll(() => rows(ally, 'temporary')).toEqual([row(before + 1)]);
    await ally.screenshot({ path: info.outputPath(`${utilisateur}-ally.png`) });
    await close(page, ALLY);
  }

  // L'objet aussi suit ses points, fiche ouverte.
  const hero = await open(gm.page, HERO);
  await gm.page.evaluate(
    async ([id, hero]) => {
      const { infusions } = game.modules.get(id).api;
      const actor = game.actors.getName(hero);
      await infusions.drain(infusions.by(actor).find((each: any) => each.surge === 'ath').id, 1);
    },
    [MODULE_ID, HERO] as const,
  );
  await expect
    .poll(async () => (await rows(hero, 'temporary'))[2])
    .toContain('Athletics · 1 Investiture');

  const foe = await open(gm.page, FOE);
  await expect
    .poll(() => rows(foe, 'temporary'))
    .toEqual([expect.stringContaining('3 Investiture · by Personnage d’essai')]);
  await foe.screenshot({ path: info.outputPath(`foe.png`) });
  await close(gm.page, FOE);

  // Le réglage coupe tout : le système ne montre que les effets des objets, comme sans le socle.
  await gm.page.evaluate((id) => game.settings.set(id, 'sheet', false), MODULE_ID);
  await expect.poll(async () => (await rows(hero, 'temporary')).join()).not.toContain('own');
  await expect(hero.locator('.ces-note')).toHaveCount(0);
  await expect.poll(() => rows(hero, 'inactive')).toEqual([]);
  await close(gm.page, HERO);
});

test('les gestes du système : détails, couper, modifier, retirer', async ({ gm, player }) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 5);
  for (const { page } of [player, gm]) {
    await infuse(gm.page, 'agi', ALLY, 2);
    await settled(gm.page, player.page);
    const sheet = await open(page, ALLY);
    const row = (type: List) => list(sheet, type).locator('.item.effect');
    await expect(row('temporary')).toHaveCount(1);

    await row('temporary').locator('a[data-action="toggle-action-details"]').click();
    await expect(row('temporary')).toHaveClass(/expanded/);

    await row('temporary').locator('[data-action="toggle-effect-active"]').click();
    await expect(row('inactive')).toHaveCount(1);
    await expect(row('temporary')).toHaveCount(0);
    await row('inactive').locator('[data-action="toggle-effect-active"]').click();
    await expect(row('temporary')).toHaveCount(1);

    const menu = async (name: string) => {
      await row('temporary').locator('[data-action="toggle-effect-controls"]').click();
      await sheet.locator('.controls-dropdown button').filter({ hasText: name }).click();
    };
    await menu('Edit');
    const window = page.locator('.application.active-effect-config');
    await expect(window).toBeVisible();
    await window.locator('[data-action="close"]').first().click();
    await expect(window).toHaveCount(0);
    // Retirer l'effet finit l'infusion.
    await menu('Remove');
    await expect(row('temporary')).toHaveCount(0);
    await expect.poll(() => points(gm.page)).toEqual({});
    await close(page, ALLY);
  }
});

test('un joueur ne lit ni le PNJ auteur, ni ce qui trahirait une illusion ; un lieu reste à part', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  const illusion = await gm.page.evaluate(
    async ([id, hero, foe]) => {
      const { infusions } = game.modules.get(id).api;
      const author = game.actors.getName(foe);
      const [item] = await author.createEmbeddedDocuments('Item', [
        { name: 'Pouvoir secret', type: 'action' },
      ]);
      const options = { surge: 'agi', points: 2 };
      const into = game.actors.getName(hero);
      await infusions.infuse(author, { ...options, into, origin: item.uuid });
      await infusions.infuse(author, { ...options, into: { location: 'Porte' } });
      const scene = game.scenes.active.id;
      const token = { scene, x: 1000, y: 300, size: 5, name: 'Garde', img: 'icons/svg/tower.svg' };
      const made = await infusions.infuse(author, { ...options, into: { token } });
      if (!made.ok) throw new Error(made.refused);
      const actor = game.actors.find((each: any) => each.flags[id]?.infusion);
      await actor.update({ 'ownership.default': CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER });
      return actor.name as string;
    },
    [MODULE_ID, HERO, FOE] as const,
  );
  await settled(gm.page, player.page);

  const seen = async (page: Page, name: string) => {
    const sheet = await open(page, name);
    const found = await rows(sheet, 'temporary');
    await close(page, name);
    return found;
  };
  expect(await seen(gm.page, HERO)).toEqual([
    expect.stringMatching(/Pouvoir secret \| Agility · 2 Investiture · by Adversaire d’essai$/),
  ]);
  const [hidden] = await seen(player.page, HERO);
  expect(hidden).toMatch(/\| {2}\| Agility · 2 Investiture$/);
  expect(await seen(gm.page, illusion)).toHaveLength(1);
  expect(await seen(player.page, illusion)).toEqual([]);
  // L'infusion de la porte n'agit pas sur son auteur.
  expect(await seen(gm.page, FOE)).toEqual([]);
});
