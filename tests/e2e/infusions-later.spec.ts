// « Décider plus tard » (issue #106) : fermer la fenêtre du début du tour ne dépense rien, et une carte la rouvre.
import type { Page } from '@playwright/test';
import { FOE, HERO } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import {
  answer,
  BEFORE,
  begin,
  button,
  cards,
  invested,
  later,
  pick,
  points,
  spent,
  tab,
  watchSpent,
  windowOf,
} from './upkeep';

const messages = (page: Page) => page.evaluate(() => game.messages.size as number);

test('la croix, Échap et le bouton ne dépensent rien ; la carte rouvre la fenêtre, même après un rechargement', async ({
  gm,
  player,
}) => {
  const combat = await begin(gm.page, player.page);
  const said = await messages(gm.page);
  await windowOf(player.page).locator('[data-action="close"]').click();
  await expect.poll(() => messages(gm.page)).toBe(said + 1);
  for (const page of [gm.page, player.page]) {
    await tab(page, 'chat');
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page)).toContainText(HERO);
    await expect(cards(page)).toContainText(/end of their turn|fin de son tour/);
    await expect(button(page)).toBeEnabled();
  }
  expect(await points(gm.page)).toEqual(BEFORE);
  expect(await invested(gm.page)).toBe(3);

  // Rouverte puis refermée, par Échap, puis par le bouton : toujours une seule carte, et rien de dépensé.
  await button(player.page).click();
  await expect(windowOf(player.page)).toHaveCount(1);
  await windowOf(player.page).locator('input[type="checkbox"]').focus();
  await player.page.keyboard.press('Escape');
  await expect(windowOf(player.page)).toHaveCount(0);
  await settled(player.page, gm.page);
  await button(player.page).click();
  await later(player.page);
  await expect(windowOf(player.page)).toHaveCount(0);
  await settled(player.page, gm.page);
  expect(await messages(gm.page)).toBe(said + 1);
  expect(await points(gm.page)).toEqual(BEFORE);

  // Les deux pages rechargées : seule la carte s'en souvient.
  await reload(gm.page);
  await reload(player.page);
  await watchSpent(gm.page);
  await tab(player.page, 'chat');
  await button(player.page).click();
  await answer(player.page, combat, { one: ['un', 1] });
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 1, soi: null });
  // La carte dit le résultat : l'annonce le dit aussi (issue #111).
  await expect.poll(() => spent(gm.page)).toEqual([true]);
  await expect.poll(() => invested(gm.page)).toBe(1);
  await tab(gm.page, 'chat');
  for (const page of [gm.page, player.page]) {
    await expect(button(page)).toBeDisabled();
    await expect(button(page)).toHaveText(/^(Settled|Réglé)$/);
  }
  // La fin du tour ne dépense pas une seconde fois.
  await tab(gm.page, 'combat');
  await combat.activate(gm.page, FOE);
  expect(await points(gm.page)).toEqual({ un: 1, deux: 1, soi: null });
  expect(await invested(gm.page)).toBe(1);
  await combat.end();
});

test('le MJ rouvre la fenêtre du personnage ; tant qu’elle est chez lui, le joueur ne l’ouvre pas', async ({
  gm,
  player,
}) => {
  const combat = await begin(gm.page, player.page);
  await later(player.page);
  for (const page of [gm.page, player.page]) await tab(page, 'chat');
  await button(gm.page).click();
  await expect(windowOf(gm.page)).toHaveCount(1);
  await button(player.page).click();
  await expect(player.page.locator('.notification.warning').last()).toContainText(
    /already open|déjà ouverte/,
  );
  expect(await windowOf(player.page).count()).toBe(0);
  // Un second clic du même la ramène, sans en ouvrir une autre.
  await button(gm.page).click();
  await settled(gm.page, player.page);
  await expect(windowOf(gm.page)).toHaveCount(1);
  await watchSpent(gm.page);
  await pick(gm.page, 'un', 1);
  await answer(gm.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 1, soi: null });
  await expect.poll(() => invested(player.page)).toBe(1);
  await expect(button(player.page)).toBeDisabled();
  expect(await spent(gm.page)).toEqual([true]);
  await combat.end();
});

for (const [label, tags] of [
  ['système seul', []],
  ['Advanced Encounters', ['@encounters']],
] as const) {
  test(
    `${label} : rien de décidé, la fin du tour dépense sans réinfuser et la carte le dit`,
    { tag: [...tags] },
    async ({ gm, player }) => {
      const combat = await begin(gm.page, player.page);
      await later(player.page);
      await tab(player.page, 'chat');
      await expect(cards(player.page)).toHaveCount(1);
      // Le MJ recharge : avec le système seul, la fin de ce tour n'est plus vue ; le tour suivant règle l'attente.
      await reload(gm.page);
      await watchSpent(gm.page);
      await tab(gm.page, 'combat');
      // Rouverte et laissée ouverte : la fin du tour la ferme.
      await button(player.page).click();
      await expect(windowOf(player.page)).toHaveCount(1);
      await combat.activate(gm.page, FOE);
      await expect(windowOf(player.page)).toHaveCount(0);
      await expect.poll(() => points(gm.page)).toEqual({ deux: 1, soi: null });
      await expect.poll(() => invested(gm.page)).toBe(2);
      await expect(button(player.page)).toBeDisabled();
      expect(await spent(gm.page)).toEqual([true]);
      await combat.nextRound();
      expect(await points(gm.page)).toEqual({ deux: 1, soi: null });
      await combat.end();
    },
  );
}

test('sans carte qui le montre, l’annonce de la dépense ne porte pas `reported`', async ({
  gm,
  player,
}) => {
  const combat = await begin(gm.page, player.page);
  await watchSpent(gm.page);
  // Validée dans la fenêtre du début du tour.
  await answer(player.page, combat);
  await expect.poll(() => spent(gm.page)).toEqual(['absent']);

  // Remise à plus tard, puis la carte supprimée : la fin du tour dépense, et rien d'autre ne le dit.
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  const said = await messages(gm.page);
  await later(player.page);
  await expect.poll(() => messages(gm.page)).toBe(said + 1);
  await gm.page.evaluate(() => game.messages.contents.at(-1).delete());
  await combat.activate(gm.page, FOE);
  await expect.poll(() => spent(gm.page)).toEqual(['absent', 'absent']);
  await combat.end();
});

test('une rencontre finie ne dépense rien, et la carte le dit', async ({ gm, player }) => {
  const combat = await begin(gm.page, player.page);
  await later(player.page);
  await tab(player.page, 'chat');
  await expect(cards(player.page)).toHaveCount(1);
  await combat.end();
  await expect(button(player.page)).toBeDisabled();
  await expect(cards(player.page)).toContainText(/combat is over|rencontre est finie/);
  expect(await points(gm.page)).toEqual(BEFORE);
});
