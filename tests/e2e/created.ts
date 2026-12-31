// Ce que partagent les essais des jetons créés : la fenêtre, le placement, ce qui est créé, le ménage.
import type { Page } from '@playwright/test';
import { FOE } from './combat';
import { expect } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

export const dialog = (page: Page) => page.locator('.ces-picture-window');

export async function compose(
  page: Page,
  fields: { name?: string; size?: string; count?: string } = {},
) {
  for (const [name, value] of Object.entries(fields)) {
    await dialog(page).locator(`[name="${name}"]`).fill(value);
  }
  await dialog(page).locator('[data-action="ok"]').click();
  await expect(dialog(page)).toHaveCount(0);
}

export const previewing = (page: Page) =>
  page.evaluate(() =>
    canvas.interface.children.some(
      (child: any) => child.constructor === (globalThis as any).PIXI.Sprite,
    ),
  );

/** Un clic au milieu d'une case. */
export async function click(page: Page, x: number, y: number) {
  await expect.poll(() => previewing(page)).toBe(true);
  const at = await page.evaluate(
    ([x, y]) => {
      const point = canvas.stage.toGlobal({ x, y });
      const box = canvas.app.view.getBoundingClientRect();
      return { x: box.left + point.x, y: box.top + point.y };
    },
    [x, y] as const,
  );
  await page.mouse.move(at.x - 30, at.y - 30);
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await page.mouse.click(at.x, at.y);
}

/** Les personnages créés, et leurs jetons, tels que cette page les a. */
export const made = (page: Page) =>
  page.evaluate(
    (id) =>
      game.actors.contents
        .filter((actor: any) => actor.flags[id]?.infusion)
        .map((actor: any) => ({
          name: actor.name as string,
          owner: actor.isOwner as boolean,
          visible: actor.visible as boolean,
          health: actor.system.resources.hea.value as number,
          max: (actor.system.resources.hea.max.value ?? actor.system.resources.hea.max) as number,
          defenses: ['phy', 'cog', 'spi'].map(
            (key) => actor.system.defenses[key].value ?? actor.system.defenses[key],
          ) as number[],
          tokens: game.scenes.contents.flatMap((scene: any) =>
            scene.tokens.contents
              .filter((token: any) => token.actorId === actor.id)
              .map((token: any) => ({
                scene: scene.name as string,
                name: token.name as string,
                img: token.texture.src as string,
                x: token.x as number,
                y: token.y as number,
                width: token.width as number,
              })),
          ),
        })),
    MODULE_ID,
  );

export const infusions = (page: Page, author: string) =>
  page.evaluate(
    ([id, name]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ id, points, target, madeCarrier, parent, carrier }: any) => ({
          id: id as string,
          points: points as number | null,
          target: target as string,
          madeCarrier: !!madeCarrier,
          linked: !!parent,
          carrier: carrier.name as string,
        })),
    [MODULE_ID, author] as const,
  );

/** Combien d'icônes cette page dessine sur les jetons créés. */
export const icons = (page: Page) =>
  page.evaluate((id) => {
    const tokens = canvas.tokens.placeables.filter(
      (token: any) => token.actor?.flags[id]?.infusion,
    );
    return tokens.map(({ effects }: any) => effects.children.length - 1) as number[];
  }, MODULE_ID);

export async function tidy(gm: { page: Page }, player: { page: Page }) {
  for (const { page } of [gm, player]) {
    if (await dialog(page).count()) await dialog(page).locator('[data-action="cancel"]').click();
    if (await previewing(page)) await page.keyboard.press('Escape');
  }
  await gm.page.evaluate(
    async ([name, id, foe]) => {
      // D'un coup : la fin du premier jeton supprime les autres, qu'une suppression un par un viserait encore.
      const created = game.actors.filter((each: any) => each.flags[id]?.infusion);
      await Actor.deleteDocuments(created.map((actor: any) => actor.id));
      for (const scene of game.scenes.contents) if (scene.name !== name) await scene.delete();
      const scene = game.scenes.getName(name);
      if (!scene.active) await scene.activate();
      // Le banc ne remet pas l'apparence d'un jeton.
      await scene.tokens
        .getName(foe)
        .update({ 'texture.src': 'icons/svg/mystery-man.svg', displayName: 0 });
    },
    [WORLD.scene, MODULE_ID, FOE] as const,
  );
  for (const { page } of [gm, player]) {
    await page.waitForFunction((name) => canvas.ready && canvas.scene?.name === name, WORLD.scene);
  }
  await settled(gm.page, player.page);
}
