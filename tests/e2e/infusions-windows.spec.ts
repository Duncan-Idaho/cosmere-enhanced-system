// La portée et les fenêtres par l'API, et un talent de reprise (docs/api.md, § 11, issue #110). Objets fictifs.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { invest, invested } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };
const DIALOGS = '.ces-recover, .ces-reinfuse';

/** Une infusion du personnage, posée par le MJ ; rend son identifiant. */
const add = (gm: Page, surge: string, into: string, points?: number) =>
  gm.evaluate(
    async ({ id, character, surge, into, points }) => {
      const target =
        into === 'self' ? into : into === 'door' ? { location: into } : game.actors.getName(into);
      const result = await game.modules
        .get(id)
        .api.infusions.infuse(game.actors.getName(character), { surge, points, into: target });
      if (!result.ok) throw new Error(result.refused);
      return result.change.after.id as string;
    },
    { ...names, surge, into, points },
  );

const range = (page: Page, infusion: string, gesture: 'reinfuse' | 'recover') =>
  page.evaluate(
    ([id, infusion, gesture]) => game.modules.get(id).api.infusions.range(infusion, gesture),
    [MODULE_ID, infusion, gesture] as const,
  );

const points = (page: Page, infusion: string) =>
  page.evaluate(
    ([id, infusion]) => game.modules.get(id).api.infusions.get(infusion)?.points as number,
    [MODULE_ID, infusion] as const,
  );

/** Ouvre la fenêtre sans attendre ; `__closed` dit quand la promesse est résolue. */
const open = (page: Page, method: 'openReinfuse' | 'openRecover', infusion: string) =>
  page.evaluate(
    ([id, method, infusion]) => {
      const g = globalThis as any;
      g.__closed = false;
      void game.modules
        .get(id)
        .api.infusions[method](infusion)
        .then(() => (g.__closed = true));
    },
    [MODULE_ID, method, infusion] as const,
  );

const closed = (page: Page) => page.evaluate(() => (globalThis as any).__closed as boolean);

const setting = (gm: Page, key: string, value: unknown) =>
  gm.evaluate(([id, key, value]) => game.settings.set(id, key as never, value as never), [
    MODULE_ID,
    key,
    value,
  ] as const);

const talent = (gm: Page, name: string, action: object) =>
  gm.evaluate(
    async ([id, character, name, action]) => {
      const [item] = await game.actors.getName(character).createEmbeddedDocuments('Item', [
        {
          name,
          type: 'talent',
          system: { description: { value: '<p>Talent d’essai.</p>' } },
          flags: { [id]: { action } },
        },
      ]);
      return item.id as string;
    },
    [MODULE_ID, WORLD.character, name, action] as const,
  );

test('la distance et le blocage, en MJ et en joueur, selon les réglages et les talents', async ({
  gm,
  player,
}) => {
  await invest(gm.page, 5);
  const far = await add(gm.page, 'grv', WORLD.adversary, 2);
  const illusion = await add(gm.page, 'ill', WORLD.adversary, 2);
  const door = await add(gm.page, 'grv', 'door', 1);
  const own = await add(gm.page, 'grv', 'self');
  await settled(gm.page, player.page);

  for (const { page } of [gm, player]) {
    expect(await range(page, far, 'recover')).toEqual({ distance: 25, blocked: true });
    expect(await range(page, far, 'reinfuse')).toEqual({ distance: 25, blocked: true });
    // Le lien de spren porte à 30 pieds.
    expect(await range(page, illusion, 'reinfuse')).toEqual({ distance: 25, blocked: false });
    expect(await range(page, illusion, 'recover')).toEqual({ distance: 25, blocked: false });
    expect(await range(page, door, 'recover')).toEqual({ distance: null, blocked: false });
    expect(await range(page, own, 'recover')).toBeNull();
    expect(await range(page, 'inconnue', 'recover')).toBeNull();
  }

  await setting(gm.page, 'illusionRecovery', 'reach');
  await settled(gm.page, player.page);
  expect(await range(player.page, illusion, 'recover')).toEqual({ distance: 25, blocked: true });
  await setting(gm.page, 'infusionsInReach', false);
  await settled(gm.page, player.page);
  expect(await range(player.page, illusion, 'recover')).toEqual({ distance: 25, blocked: false });
  await setting(gm.page, 'infusionsInReach', true);
  await talent(gm.page, 'Portée (essai)', { infusionReach: { feet: 30 } });
  await settled(gm.page, player.page);
  expect(await range(player.page, far, 'reinfuse')).toEqual({ distance: 25, blocked: false });
});

for (const who of ['player', 'gm'] as const) {
  const by = who === 'gm' ? 'le MJ' : 'le joueur';

  test(`les deux fenêtres ouvertes par l’API, par ${by}`, async ({ gm, player }) => {
    const { page } = who === 'gm' ? gm : player;
    await setting(gm.page, 'infusionsInReach', false);
    await invest(gm.page, 3);
    const first = await add(gm.page, 'grv', WORLD.adversary, 3);
    await add(gm.page, 'adh', 'door', 1);
    await settled(gm.page, player.page);

    await open(page, 'openRecover', first);
    const recover = page.locator('.application.ces-recover, dialog.ces-recover');
    // Cette infusion seule, prise en entier par défaut, dans la place qui reste.
    await expect(recover.locator('.form-group[data-infusion]')).toHaveCount(1);
    await expect(recover.locator('[name="points"]')).toHaveValue('2');
    expect(await closed(page)).toBe(false);
    await recover.locator('[name="points"]').fill('1');
    await recover.locator('button[data-action="ok"]').click();
    await expect.poll(() => points(gm.page, first)).toBe(2);
    await expect.poll(() => invested(gm.page)).toBe(4);
    await expect.poll(() => closed(page)).toBe(true);

    await settled(gm.page, player.page);
    await open(page, 'openReinfuse', first);
    const reinfuse = page.locator('.application.ces-reinfuse, dialog.ces-reinfuse');
    await expect(reinfuse.locator(`input[name="pick"][value="${first}"]`)).toBeChecked();
    await reinfuse.locator('input[name="points"]').fill('2');
    await reinfuse.locator('button[data-action="ok"]').click();
    await expect.poll(() => points(gm.page, first)).toBe(4);
    await expect.poll(() => invested(gm.page)).toBe(2);
    await expect.poll(() => closed(page)).toBe(true);

    await open(page, 'openRecover', 'inconnue');
    await expect.poll(() => closed(page)).toBe(true);
    await expect(page.locator(DIALOGS)).toHaveCount(0);
  });

  test(`l’usage d’un talent de reprise sur la fiche, par ${by}`, async ({ gm, player }) => {
    const { page } = who === 'gm' ? gm : player;
    const other = who === 'gm' ? player.page : gm.page;
    const item = await talent(gm.page, 'Reprise (essai)', { recovers: true });
    await invest(gm.page, 2);
    await setting(gm.page, 'infusionsInReach', false);
    await settled(gm.page, player.page);
    const stored = () =>
      gm.page.evaluate(
        ([character, item]) => {
          const data = game.actors.getName(character).items.get(item).toObject();
          delete data._stats;
          return data;
        },
        [WORLD.character, item] as const,
      );
    const before = await stored();
    const messages = () => gm.page.evaluate(() => game.messages.size as number);

    const use = async () => {
      const sheetId = await page.evaluate(async (name) => {
        const actor = game.actors.getName(name);
        await actor.sheet.render(true);
        actor.sheet.setPosition({ left: 0, top: 0 });
        return actor.sheet.id as string;
      }, WORLD.character);
      const sheet = page.locator(`[id="${sheetId}"]`);
      await sheet.locator('nav [data-tab="talents"]').first().click();
      const count = await messages();
      await sheet.locator(`.item[data-item-id="${item}"] [data-action="use-item"]`).first().click();
      // La description est publiée, comme sans le socle.
      await expect.poll(messages).toBe(count + 1);
      await settled(gm.page, player.page);
    };

    // Rien d'infusé : l'usage reste celui du système.
    await use();
    await expect(page.locator(DIALOGS)).toHaveCount(0);

    const infusion = await add(gm.page, 'grv', WORLD.adversary, 2);
    await settled(gm.page, player.page);
    await use();
    const window = page.locator('.application.ces-recover, dialog.ces-recover');
    await expect(window).toHaveCount(1);
    await expect(other.locator(DIALOGS)).toHaveCount(0);
    await window.locator('button[data-action="ok"]').click();
    await expect.poll(() => invested(gm.page)).toBe(4);
    await expect.poll(async () => (await points(gm.page, infusion)) ?? 0).toBe(0);
    await expect(page.locator(DIALOGS)).toHaveCount(0);
    expect(await stored()).toEqual(before);
  });
}
