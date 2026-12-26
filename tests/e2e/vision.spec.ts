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

/** Ce que la page dessine : nom et visibilité de chaque jeton, et les jetons sélectionnés. */
const drawn = (page: Page) =>
  page.evaluate(() => ({
    visible: canvas.tokens.placeables
      .filter((token: any) => token.visible && token.mesh.visible)
      .map((token: any) => token.name as string)
      .sort(),
    controlled: canvas.tokens.controlled.map((token: any) => token.name as string),
  }));

/** La luminosité la plus forte à l'écran dans l'emprise du jeton : 0 quand il est sous le noir. */
async function brightness(page: Page, name: string): Promise<number> {
  const clip = await page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    const from = canvas.clientCoordinatesFromCanvas({ x: token.x, y: token.y });
    const to = canvas.clientCoordinatesFromCanvas({ x: token.x + token.w, y: token.y + token.h });
    return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y };
  }, name);
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return data.reduce((max, value, index) => (index % 4 === 3 ? max : Math.max(max, value)), 0);
  }, png);
}

/** Une autre scène, avec sa vision des jetons : ses jetons sont ceux de la scène préparée. */
for (const tokenVision of [false, true]) {
  test(`un joueur garde ses autres jetons d’un Disoriented, et les reprend d’un clic (vision de la scène : ${tokenVision})`, async ({
    gm,
    player,
  }) => {
    const { character, ally, adversary } = WORLD;
    const observed = 'Observé';
    await gm.page.evaluate(
      async ([name, player, tokenVision]) => {
        if (tokenVision) {
          await canvas.scene.update({
            tokenVision: true,
            'environment.globalLight.enabled': true,
          });
        }
        const actor = await Actor.create({
          name,
          type: 'character',
          ownership: {
            default: 0,
            [game.users.getName(player).id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER,
          },
        });
        await canvas.scene.createEmbeddedDocuments('Token', [
          { name, actorId: actor.id, actorLink: true, x: 1500, y: 800 },
        ]);
      },
      [observed, WORLD.player, tokenVision] as const,
    );
    await automate(gm.page, 'auto');
    await toggle(gm.page, true);
    await expect.poll(async () => (await sight(player.page)).reduced).toBe(true);
    await settled(gm.page, player.page);
    await player.page.evaluate(() => canvas.tokens.releaseAll());

    // Ses deux jetons sont dessinés ; l'adversaire et l'allié observé, hors du rayon, restent cachés.
    await expect
      .poll(() => drawn(player.page))
      .toEqual({
        visible: [ally, character].sort(),
        controlled: [],
      });
    expect((await drawn(player.page)).visible).not.toContain(adversary);
    await expect.poll(() => brightness(player.page, ally)).toBeGreaterThan(60);
    await player.page.screenshot({ path: test.info().outputPath('reduit.png') });

    // Le MJ le déplace : il reste dessiné à sa nouvelle place.
    await gm.page.evaluate(
      (name) => canvas.scene.tokens.getName(name).update({ x: 400, y: 800 }),
      ally,
    );
    await settled(gm.page, player.page);
    await expect.poll(() => brightness(player.page, ally)).toBeGreaterThan(60);

    // Un clic sur l'autre jeton le sélectionne, et la vue se rétablit.
    const point = await player.page.evaluate((name) => {
      const token = canvas.tokens.placeables.find((t: any) => t.name === name);
      return canvas.clientCoordinatesFromCanvas(token.center);
    }, ally);
    await player.page.mouse.move(point.x, point.y);
    await player.page.mouse.click(point.x, point.y);
    await expect.poll(async () => (await drawn(player.page)).controlled).toEqual([ally]);
    await expect.poll(async () => (await sight(player.page)).tokenVision).toBe(tokenVision);
    // La vue rétablie, plus rien n'est découvert à part.
    expect(
      await player.page.evaluate(
        (id) => canvas.visibility.children.filter((c: any) => c.name?.startsWith(id)).length,
        MODULE_ID,
      ),
    ).toBe(0);
    if (!tokenVision) {
      await expect
        .poll(async () => (await drawn(player.page)).visible)
        .toEqual([ally, adversary, character, observed].sort());
    }
  });
}
