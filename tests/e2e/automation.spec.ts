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
      bossTurns: game.settings.get(id, 'afflictedBossTurns') as string,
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
    format: 10,
    bossTurns: 'slow',
    messages: 0,
  });

  const configuration = await openConfiguration(page);
  await configuration.locator(`[data-tab="${MODULE_ID}"]`).first().click();
  await configuration.locator(menuButton).click();

  const form = page.locator(`#${MODULE_ID}-automation`);
  // Le choix général, les 19 règles et les 6 réglages à choix, chacun sous sa règle.
  await expect(form.locator('select')).toHaveCount(26);
  const boss = form.locator('select[name="afflictedBossTurns"]');
  await expect(
    form.locator('.form-group:has(select[name="afflicted.turnEnd"]) + .form-group select'),
  ).toHaveAttribute('name', 'afflictedBossTurns');
  await expect(boss).toHaveValue('slow');
  await form.locator('select[name="general"]').selectOption('auto');
  const modes = form.locator('select[name="general"], select[name*="."]');
  for (const select of await modes.all()) await expect(select).toHaveValue('auto');
  await expect(boss).toHaveValue('slow');
  await form.locator('select[name="speed.net"]').selectOption('manual');
  await boss.selectOption('both');
  await form.locator('button[type="submit"]').click();
  await expect(form).toBeHidden();

  const expected = { default: 'auto', rules: { 'speed.net': 'manual' } };
  await expect.poll(async () => (await read(page)).automation).toEqual(expected);
  // Le joueur lit le réglage du monde, sans carte de chat.
  await expect.poll(async () => (await read(player.page)).automation).toEqual(expected);
  await expect.poll(async () => (await read(player.page)).bossTurns).toBe('both');
  expect(
    await page.evaluate((id) => game.modules.get(id).api.rules.mode('speed.net'), MODULE_ID),
  ).toBe('manual');
  expect(
    await player.page.evaluate(
      (id) => game.modules.get(id).api.rules.mode('braced.end'),
      MODULE_ID,
    ),
  ).toBe('auto');
  await settled(page, player.page);
  expect((await read(page)).messages).toBe(0);

  // Le joueur ne voit pas le menu.
  const theirs = await openConfiguration(player.page);
  await expect(theirs).toBeVisible();
  await expect(theirs.locator(menuButton)).toHaveCount(0);
});

/**
 * Un réglage qu'une ancienne version d'Advanced Encounters a laissé dans le monde : la 2.0 ne le déclare plus, il ne se
 * lit et ne s'écrit que dans le stockage. `null` : l'efface.
 */
const storeOld = (page: Page, key: string, value: boolean | string | null) =>
  page.evaluate(
    async ([key, value]) => {
      const stored = game.settings.storage.get('world').find((setting: any) => setting.key === key);
      if (value === null) return void (await stored?.delete());
      const data = { key, value: JSON.stringify(value) };
      await (stored ? stored.update(data) : foundry.documents.Setting.create(data));
    },
    [`${ENCOUNTERS}.${key}`, value] as const,
  );

test(
  'les réglages d’Advanced Encounters sont repris une seule fois',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const { page } = gm;
    const set = (key: string, value: boolean | string | null) => storeOld(page, key, value);

    try {
      await set('afflictedDamage', false);
      await set('disorientedVision', true);
      await set('afflictedBossTurns', 'both');
      // Le départ d'un monde neuf, quoi qu'un essai précédent ait laissé : la reprise s'ajoute au réglage en place.
      await page.evaluate(async (id) => {
        await game.settings.set(id, 'takenOver', [
          'cosmere-advanced-cards',
          'cosmere-advanced-encounters',
          'cosmere-stormlight-spheres',
        ]);
        await game.settings.set(id, 'automation', { default: 'manual', rules: {} });
        await game.settings.set(id, 'formatVersion', 0);
      }, MODULE_ID);
      await reload(page);

      const expected = {
        default: 'manual',
        rules: {
          'surprised.turnEnd': 'auto',
          'empowered.refill': 'auto',
          'disoriented.vision': 'auto',
        },
      };
      await expect.poll(async () => (await read(page)).format).toBe(10);
      expect((await read(page)).automation).toEqual(expected);
      expect((await read(page)).bossTurns).toBe('both');
      expect((await read(player.page)).bossTurns).toBe('both');
      expect((await read(player.page)).automation).toEqual(expected);

      // La deuxième fois, rien n'est repris.
      await set('afflictedDamage', true);
      await set('afflictedBossTurns', 'fast');
      await reload(page);
      await settled(page);
      expect((await read(page)).automation).toEqual(expected);
      expect((await read(page)).bossTurns).toBe('both');
    } finally {
      for (const key of ['afflictedDamage', 'disorientedVision', 'afflictedBossTurns']) {
        await set(key, null);
      }
    }
  },
);

test(
  'Advanced Encounters activé après le premier lancement du socle : ses réglages sont repris, une fois',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    void ENCOUNTERS;
    const { page } = gm;
    const taken = () =>
      page.evaluate((id) => game.settings.get(id, 'takenOver') as string[], MODULE_ID);
    const setBoss = (value: string | null) => storeOld(page, 'afflictedBossTurns', value);
    try {
      // Le socle a déjà fait ses étapes de format, sans ce module : seuls les deux autres sont notés repris.
      await setBoss('fast');
      await page.evaluate(
        (id) =>
          game.settings.set(id, 'takenOver', [
            'cosmere-advanced-cards',
            'cosmere-stormlight-spheres',
          ]),
        MODULE_ID,
      );
      await reload(page);
      const expected = {
        default: 'manual',
        rules: {
          'surprised.turnEnd': 'auto',
          'afflicted.turnEnd': 'auto',
          'empowered.refill': 'auto',
        },
      };
      await expect.poll(taken).toContain(ENCOUNTERS);
      expect((await read(page)).automation).toEqual(expected);
      expect((await read(player.page)).bossTurns).toBe('fast');

      // Le MJ remet une règle en manuel : un rechargement ne la reprend pas.
      await page.evaluate(
        (id) => game.settings.set(id, 'automation', { default: 'manual', rules: {} }),
        MODULE_ID,
      );
      await reload(page);
      await settled(page);
      expect((await read(page)).automation).toEqual({ default: 'manual', rules: {} });
    } finally {
      await setBoss(null);
    }
  },
);
