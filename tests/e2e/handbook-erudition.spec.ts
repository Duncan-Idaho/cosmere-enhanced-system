// Retirer le talent Érudition du Stormlight Handbook défait ses choix (#59). Le talent est retrouvé par la règle fautive
// qu'il porte ; rien de son contenu n'est recopié.
import type { Page } from '@playwright/test';
import { HERO } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { HANDBOOK } from './modules';

/** Donne le talent au personnage. */
const give = (page: Page) =>
  page.evaluate(
    async ({ handbook, name }) => {
      for (const pack of game.packs) {
        if (pack.metadata.packageName !== handbook || pack.metadata.type !== 'Item') continue;
        const talent = (await pack.getDocuments({ type: 'talent' })).find((item: any) =>
          [...(item.system.events ?? [])].some((rule: any) =>
            rule.handler?.macro?.command?.includes('talents.erudition.clear'),
          ),
        );
        if (!talent) continue;
        await game.actors.getName(name).createEmbeddedDocuments('Item', [talent.toObject()]);
        return;
      }
      throw new Error('talent absent du Handbook');
    },
    { handbook: HANDBOOK, name: HERO },
  );

/** Les rangs, les expertises et les choix retenus par le Handbook. */
const read = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    const ranks = Object.entries(actor.system.skills as Record<string, { rank: number }>);
    return {
      ranks: Object.fromEntries(ranks.filter(([, s]) => s.rank).map(([id, s]) => [id, s.rank])),
      expertises: Object.keys(actor.system.expertises ?? {}),
      skills: (actor.getFlag('cosmere-rpg', 'talent.erudition.skills.selected') ?? []) as string[],
      talents: actor.items.filter((item: any) => item.type === 'talent').length as number,
    };
  }, HERO);

/** La fiche sur l'onglet des talents, et la ligne du talent. */
async function openTalent(page: Page) {
  const ids = await page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.sheet.render(true);
    actor.sheet.setPosition({ left: 0, top: 0 });
    return {
      sheet: actor.sheet.id as string,
      item: actor.items.find((item: any) => item.type === 'talent').id as string,
    };
  }, HERO);
  const sheet = page.locator(`[id="${ids.sheet}"]`);
  await sheet.locator('nav [data-tab="talents"]').first().click();
  return sheet.locator(`.item[data-item-id="${ids.item}"]`);
}

/** Le clic « Retirer » du menu du talent, sur la fiche. */
async function removeOnSheet(page: Page) {
  const talent = await openTalent(page);
  await talent.locator('a[data-action="toggle-actions-controls"]').click();
  await page.getByText('Remove', { exact: true }).click();
}

for (const who of ['player', 'gm'] as const) {
  test(
    `Érudition retiré par ${who === 'gm' ? 'le MJ' : 'le joueur'} : rangs et expertise rendus, sans erreur`,
    { tag: '@handbook' },
    async ({ gm, player }) => {
      const seen = [gm.erreurs.length, player.erreurs.length];
      const before = await read(gm.page);

      await give(player.page);
      await settled(player.page);
      // Le dialogue des choix du Handbook : le sujet est le retrait, pas la façon de l'ouvrir.
      await player.page.evaluate((name) => {
        const { macros } = (globalThis as any).stormlightHandbook;
        void macros.talents.erudition.choose(game.actors.getName(name));
      }, HERO);
      const dialog = player.page.locator('dialog.erudition');
      const second = dialog.locator('select[name="skills.1"]');
      const other = await second.locator('option').nth(1).getAttribute('value');
      await second.selectOption(other!);
      await settled(player.page);
      await dialog.locator('button[type="submit"]').click();
      await expect.poll(async () => (await read(gm.page)).skills.length).toBe(2);
      await expect
        .poll(async () => (await read(gm.page)).expertises.length)
        .toBe(before.expertises.length + 1);
      await settled(player.page);

      await removeOnSheet((who === 'gm' ? gm : player).page);
      await expect.poll(() => read(gm.page)).toEqual(before);
      await settled(player.page);
      await settled(gm.page);

      const errors = [...gm.erreurs.slice(seen[0]), ...player.erreurs.slice(seen[1])];
      expect(errors.filter((error) => /getFlag|erudition/i.test(error))).toEqual([]);
    },
  );
}
