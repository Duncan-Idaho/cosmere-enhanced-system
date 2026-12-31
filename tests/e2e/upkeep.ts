// Ce que partagent les essais de la dépense des infusions : la règle, l'investiture, la pose, la fenêtre du début du tour.
import type { Page } from '@playwright/test';
import { FOE, HERO, seat } from './combat';
import { expect } from './fixtures';
import { MODULE_ID } from './world';

/** La règle, et des infusions qui se réinfusent d'où l'on est : les jetons sont loin l'un de l'autre. */
export const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(
    async ([id, mode]) => {
      await game.settings.set(id, 'automation', { default: mode, rules: {} });
      await game.settings.set(id, 'infusionsInReach', false);
    },
    [MODULE_ID, mode] as const,
  );

export const invest = (page: Page, value: number) =>
  page.evaluate(
    async ([name, value]) => {
      const actor = game.actors.getName(name);
      // En deux écritures : le système remplit une investiture dont le maximum change.
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': value });
    },
    [HERO, value] as const,
  );

export const invested = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.inv.value as number, HERO);

/** Une infusion du personnage ; la surge sert ici de nom. */
export const infuse = (
  page: Page,
  surge: string,
  into: string,
  points?: number,
  upkeep: object = {},
) =>
  page.evaluate(
    async ({ id, hero, surge, into, points, upkeep }) => {
      const target = into === 'self' ? into : game.actors.getName(into);
      const result = await game.modules
        .get(id)
        .api.infusions.infuse(game.actors.getName(hero), { surge, points, into: target, upkeep });
      if (!result.ok) throw new Error(result.refused);
    },
    { id: MODULE_ID, hero: HERO, surge, into, points, upkeep },
  );

/** Les points de chaque infusion du personnage, par surge. */
export const points = (page: Page): Promise<Record<string, number | null>> =>
  page.evaluate(
    ({ id, hero }) =>
      Object.fromEntries(
        game.modules
          .get(id)
          .api.infusions.by(game.actors.getName(hero))
          .map(({ surge, points }: any) => [surge, points]),
      ),
    { id: MODULE_ID, hero: HERO },
  );

export const REINFUSE = /reinfuse|réinfuser/i;

export const windowOf = (page: Page) =>
  page.locator('dialog.ces-reinfuse, .application.ces-reinfuse');

/** L'identifiant de l'infusion de cette surge. */
export const idOf = (page: Page, surge: string): Promise<string> =>
  page.evaluate(
    ({ id, hero, surge }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(hero))
        .find((each: any) => each.surge === surge).id as string,
    { id: MODULE_ID, hero: HERO, surge },
  );

/** Choisit l'infusion à prolonger, par sa surge, et combien y remettre. */
export async function pick(page: Page, surge: string, value: number) {
  const window = windowOf(page);
  await window.locator(`input[name="pick"][value="${await idOf(page, surge)}"]`).check();
  await window.locator('input[name="points"]').fill(String(value));
}

/** Répond à la fenêtre ; `illusions` : les points à remettre, par rang ; `stop` : arrêter celles sur soi. */
export async function answer(
  page: Page,
  combat: Awaited<ReturnType<typeof seat>>,
  {
    one,
    illusions = [],
    stop = false,
  }: { one?: [surge: string, points: number]; illusions?: number[]; stop?: boolean } = {},
) {
  await expect(windowOf(page)).toHaveCount(1);
  if (one) await pick(page, ...one);
  for (const [index, value] of illusions.entries()) {
    await windowOf(page).locator('input[name^="add."]').nth(index).fill(String(value));
  }
  if (stop) await windowOf(page).locator('input[type="checkbox"]').uncheck();
  await windowOf(page).locator('button[data-action="ok"]').click();
  await expect(windowOf(page)).toHaveCount(0);
  await combat.wait();
}

export const tab = (page: Page, name: 'chat' | 'combat') =>
  page.locator(`#sidebar [data-tab="${name}"]`).first().click();

/** Les cartes d'attente, dans le journal. */
export const cards = (page: Page) => page.locator('#chat .chat-message:has(.ces-later)');
export const button = (page: Page) => cards(page).locator('button.ces-later-open');

/** Deux infusions et une sur soi, puis le deuxième tour du personnage : la fenêtre est ouverte chez le joueur. */
export async function begin(gm: Page, player: Page) {
  await automate(gm, 'auto');
  await invest(gm, 3);
  const combat = await seat(gm, player);
  await combat.start();
  await combat.activate(player, HERO);
  await infuse(gm, 'un', FOE, 1);
  await infuse(gm, 'deux', FOE, 2);
  await infuse(gm, 'soi', 'self');
  await combat.nextRound();
  await combat.activate(player, HERO);
  await expect(windowOf(player)).toHaveCount(1);
  return combat;
}

export async function later(page: Page) {
  await windowOf(page).locator('button[data-action="later"]').click();
  await expect(windowOf(page)).toHaveCount(0);
}
export const BEFORE = { un: 1, deux: 2, soi: null };

/** Note les dépenses annoncées faites ; à refaire après un rechargement. */
export const watchSpent = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    // La page sert à plusieurs essais : un seul écouteur.
    if (g.__spentHook) Hooks.off(`${id}.rule`, g.__spentHook);
    g.__spent = [];
    g.__spentHook = Hooks.on(`${id}.rule`, ({ rule, phase, request }: any) => {
      if (rule === 'infusion.upkeep' && phase === 'done') {
        g.__spent.push(request.data.reported ?? 'absent');
      }
    });
  }, MODULE_ID);

/** Le champ `reported` de chacune. */
export const spent = (page: Page) =>
  page.evaluate(() => (globalThis as any).__spent as (boolean | 'absent')[]);
