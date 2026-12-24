// Le module activé ne change rien au jeu : il se charge chez le MJ et le joueur, sans erreur (contrôle de fixtures.ts),
// et un état posé par le clic réel sur la palette du jeton reste celui du système, complété par ce qu'il change.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { ENCOUNTERS } from './modules';
import { MODULE_ID, WORLD } from './world';

const read = (page: Page) =>
  page.evaluate(
    ({ id, name }) => {
      const actor = game.actors.getName(name);
      return {
        active: game.modules.get(id).active as boolean,
        messages: game.messages.size as number,
        effects: actor.effects.map((effect: any) => ({
          statuses: [...effect.statuses] as string[],
          flags: Object.keys(effect.flags).filter((scope) => scope === id),
        })),
      };
    },
    { id: MODULE_ID, name: WORLD.character },
  );

test('le module se charge et un état posé à la souris reste celui du système', async ({
  gm,
  player,
}) => {
  const page = player.page;
  const point = await page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((token: any) => token.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x, y };
  }, WORLD.character);
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y, { button: 'right' });

  const hud = page.locator('#token-hud');
  await hud.locator('[data-action="togglePalette"][data-palette="effects"]').click();
  await hud.locator('.status-effects [data-status-id="prone"]').click();

  const expected = {
    active: true,
    messages: 0,
    effects: [{ statuses: ['prone'], flags: [MODULE_ID] }],
  };
  await expect.poll(() => read(gm.page)).toEqual(expected);
  await settled(page, gm.page);
  expect(await read(gm.page)).toEqual(expected);
  expect(await read(page)).toEqual(expected);
});

test(
  'le module se charge à côté d’Advanced Encounters',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    for (const { page } of [gm, player]) {
      const active = await page.evaluate(
        (ids) => ids.map((id) => game.modules.get(id)?.active as boolean),
        [MODULE_ID, ENCOUNTERS],
      );
      expect(active).toEqual([true, true]);
    }
  },
);
