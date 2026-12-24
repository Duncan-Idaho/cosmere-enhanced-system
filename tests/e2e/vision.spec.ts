// Règle `disoriented.vision` : la vision des jetons d'un Disoriented est réduite au rayon de ses sens, chez le MJ et
// chez le joueur, puis remise.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

const sight = (page: Page) =>
  page.evaluate(({ id, character }) => {
    const token = game.scenes.active.tokens.getName(character);
    const source = token._source;
    return {
      enabled: source.sight.enabled as boolean,
      range: source.sight.range as number | null,
      modes: JSON.stringify(source.detectionModes),
      reduced: token.flags[id]?.disorientedVision !== undefined,
      // Ce que le canevas de cette page applique, et ce que la scène a d'enregistré.
      tokenVision: canvas.scene.tokenVision as boolean,
      stored: canvas.scene._source.tokenVision as boolean,
    };
  }, names);

const senses = (page: Page) =>
  page.evaluate(
    ({ character }) => game.actors.getName(character).system.senses.range.value as number,
    names,
  );

const toggle = (page: Page, active: boolean) =>
  page.evaluate(
    ([{ character }, active]) =>
      game.actors.getName(character).toggleStatusEffect('disoriented', { active }),
    [names, active] as const,
  );

const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(
    ([id, mode]) =>
      game.settings.set(id, 'automation', {
        default: 'manual',
        rules: { 'disoriented.vision': mode },
      }),
    [MODULE_ID, mode] as const,
  );

test('la vision d’un Disoriented est réduite au rayon de ses sens, puis remise', async ({
  gm,
  player,
}) => {
  const before = await sight(gm.page);
  const limit = await senses(gm.page);
  expect(before.reduced).toBe(false);
  expect(before.tokenVision).toBe(false);

  // En manuel : rien ne change.
  await toggle(gm.page, true);
  await settled(gm.page, player.page);
  expect(await sight(gm.page)).toEqual(before);
  expect(await sight(player.page)).toEqual(before);

  // La règle passe en auto : le jeton est réduit, ses valeurs d'origine gardées.
  await automate(gm.page, 'auto');
  await expect.poll(async () => (await sight(gm.page)).reduced).toBe(true);
  await settled(gm.page, player.page);
  const reduced = await sight(gm.page);
  // Une portée de vue plus courte que les sens est gardée ; la perception de la lumière est bornée aux sens.
  expect(reduced).toMatchObject({
    enabled: true,
    range: Math.min(before.range ?? limit, limit),
    tokenVision: false,
    stored: false,
  });
  expect(reduced.modes).toContain(`"range":${limit}`);
  expect(reduced.modes).toContain('lightPerception');
  // Chez le joueur, la vision des jetons vaut pour son canevas seulement : la scène n'est pas modifiée.
  await expect.poll(async () => (await sight(player.page)).tokenVision).toBe(true);
  expect(await sight(player.page)).toEqual({ ...reduced, tokenVision: true });

  // L'état finit : tout revient.
  await toggle(player.page, false);
  await expect.poll(() => sight(gm.page)).toEqual(before);
  await expect.poll(() => sight(player.page)).toEqual(before);

  // L'état revient, puis la règle repasse en manuel : tout revient aussi.
  await toggle(player.page, true);
  await expect.poll(async () => (await sight(player.page)).tokenVision).toBe(true);
  await automate(gm.page, 'manual');
  await expect.poll(() => sight(gm.page)).toEqual(before);
  await expect.poll(() => sight(player.page)).toEqual(before);
  expect(await gm.page.evaluate(() => game.messages.size)).toBe(0);
});
