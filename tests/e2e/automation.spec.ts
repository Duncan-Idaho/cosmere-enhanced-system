// Le réglage « manuel ou auto » : la fenêtre à la souris, chez le MJ et le joueur, et la reprise des anciens réglages.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { ENCOUNTERS } from './modules';
import { MODULE_ID } from './world';

const read = (page: Page) =>
  page.evaluate(
    (id) => ({
      automation: game.settings.get(id, 'automation'),
      format: game.settings.get(id, 'formatVersion') as number,
      messages: game.messages.size as number,
    }),
    MODULE_ID,
  );

/** La fenêtre de configuration des réglages, sur la catégorie du module. */
async function openConfiguration(page: Page) {
  await page.locator('#sidebar [data-tab="settings"]').first().click();
  await page.locator('#settings button[data-app="configure"]').click();
  return page.locator('#settings-config');
}

const menuButton = `button[data-action="openSubmenu"][data-key="${MODULE_ID}.automation"]`;

test('le choix général règle toutes les règles, puis chacune se change', async ({ gm, player }) => {
  const { page } = gm;
  expect(await read(page)).toEqual({
    automation: { default: 'manual', rules: {} },
    format: 1,
    messages: 0,
  });

  const configuration = await openConfiguration(page);
  await configuration.locator(`[data-tab="${MODULE_ID}"]`).first().click();
  await configuration.locator(menuButton).click();

  const form = page.locator(`#${MODULE_ID}-automation`);
  await expect(form.locator('select')).toHaveCount(15);
  await form.locator('select[name="general"]').selectOption('auto');
  for (const select of await form.locator('select').all()) await expect(select).toHaveValue('auto');
  await form.locator('select[name="speed.net"]').selectOption('manual');
  await form.locator('button[type="submit"]').click();
  await expect(form).toBeHidden();

  const expected = { default: 'auto', rules: { 'speed.net': 'manual' } };
  await expect.poll(async () => (await read(page)).automation).toEqual(expected);
  // Le joueur lit le réglage du monde, sans carte de chat.
  await expect.poll(async () => (await read(player.page)).automation).toEqual(expected);
  await settled(page, player.page);
  expect((await read(page)).messages).toBe(0);

  // Le joueur ne voit pas le menu.
  const theirs = await openConfiguration(player.page);
  await expect(theirs).toBeVisible();
  await expect(theirs.locator(menuButton)).toHaveCount(0);
});

test(
  'les réglages d’Advanced Encounters sont repris une seule fois',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const { page } = gm;
    const set = (key: string, value: boolean) =>
      page.evaluate(([scope, key, value]) => game.settings.set(scope, key, value), [
        ENCOUNTERS,
        key,
        value,
      ] as const);
    const before = await page.evaluate(
      (scope) =>
        ['afflictedDamage', 'disorientedVision'].map(
          (key) => [key, game.settings.get(scope, key) as boolean] as const,
        ),
      ENCOUNTERS,
    );

    try {
      await set('afflictedDamage', false);
      await set('disorientedVision', true);
      await page.evaluate((id) => game.settings.set(id, 'formatVersion', 0), MODULE_ID);
      await reload(page);

      const expected = {
        default: 'manual',
        rules: {
          'surprised.turnEnd': 'auto',
          'empowered.refill': 'auto',
          'disoriented.vision': 'auto',
        },
      };
      await expect.poll(async () => (await read(page)).format).toBe(1);
      expect((await read(page)).automation).toEqual(expected);
      expect((await read(player.page)).automation).toEqual(expected);

      // La deuxième fois, rien n'est repris.
      await set('afflictedDamage', true);
      await reload(page);
      await settled(page);
      expect((await read(page)).automation).toEqual(expected);
    } finally {
      for (const [key, value] of before) await set(key, value);
    }
  },
);
