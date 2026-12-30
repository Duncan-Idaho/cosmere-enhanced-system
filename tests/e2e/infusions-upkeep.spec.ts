// La dépense des infusions au début du tour de leur auteur (règle `infusion.upkeep`, docs/api.md, § 11), dans une vraie
// rencontre : avec le système seul, puis avec Advanced Encounters.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, taken } from './combat';
import { expect, test } from './fixtures';
import { reload } from './foundry';
import { MODULE_ID } from './world';

const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(([id, mode]) => game.settings.set(id, 'automation', { default: mode, rules: {} }), [
    MODULE_ID,
    mode,
  ] as const);

const invest = (page: Page, value: number) =>
  page.evaluate(
    async ([name, value]) => {
      const actor = game.actors.getName(name);
      // En deux écritures : le système remplit une investiture dont le maximum change.
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': value });
    },
    [HERO, value] as const,
  );

const invested = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.inv.value as number, HERO);

/** Une infusion du personnage ; la surge sert ici de nom. */
const infuse = (page: Page, surge: string, into: string, points?: number, upkeep: object = {}) =>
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
const points = (page: Page): Promise<Record<string, number | null>> =>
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

const windowOf = (page: Page) => page.locator('dialog.ces-reinfuse, .application.ces-reinfuse');

/** Répond à la fenêtre du début du tour ; `added` : les points à remettre, par rang dans la liste. */
async function answer(
  page: Page,
  combat: Awaited<ReturnType<typeof seat>>,
  added: Record<number, number> = {},
) {
  await expect(windowOf(page)).toHaveCount(1);
  for (const [index, value] of Object.entries(added)) {
    await windowOf(page).locator('input[data-infusion]').nth(Number(index)).fill(String(value));
  }
  await windowOf(page).locator('button[data-action="ok"]').click();
  await expect(windowOf(page)).toHaveCount(0);
  await combat.wait();
}

const goBack = async (page: Page, combat: Awaited<ReturnType<typeof seat>>) => {
  await page.evaluate(() => game.combat.previousRound());
  await combat.wait();
};

for (const [label, tag] of [
  ['système seul', []],
  ['Advanced Encounters', ['@encounters']],
] as const) {
  test(
    `${label}, en auto : un point par tour de l’auteur, une cadence, et jamais deux fois`,
    {
      tag: [...tag],
    },
    async ({ gm, player }) => {
      await automate(gm.page, 'auto');
      await invest(gm.page, 1);
      // Hors rencontre, puis avant son tour dans le premier round : son prochain tour compte.
      await infuse(player.page, 'avant', ALLY, 2);
      const combat = await seat(gm.page, player.page);
      await combat.start();
      await infuse(gm.page, 'tot', FOE, 2);
      expect(await points(gm.page)).toEqual({ avant: 2, tot: 2 });
      await combat.activate(player.page, HERO);
      // La fenêtre est chez le joueur, et rien ne part avant sa réponse.
      await expect(windowOf(player.page)).toHaveCount(1);
      expect(await windowOf(gm.page).count()).toBe(0);
      expect(await points(gm.page)).toEqual({ avant: 2, tot: 2 });
      await answer(player.page, combat);
      await expect.poll(() => points(gm.page)).toEqual({ avant: 1, tot: 1 });

      // Pendant son tour : ce tour-ci ne compte pas.
      await infuse(gm.page, 'un', FOE, 1);
      await infuse(gm.page, 'deux', FOE, 2);
      await infuse(gm.page, 'lent', FOE, 2, { every: 3 });
      await infuse(gm.page, 'soi', 'self');
      // Jamais au tour de la cible, ni à la fin d'un round où l'auteur a joué.
      await combat.activate(gm.page, FOE);
      await combat.nextRound();
      const placed = { avant: 1, tot: 1, un: 1, deux: 2, lent: 2, soi: null };
      expect(await points(gm.page)).toEqual(placed);

      await combat.activate(player.page, HERO);
      await answer(player.page, combat);
      const second = { deux: 1, lent: 2, soi: null };
      for (const page of [gm.page, player.page]) {
        await expect.poll(() => points(page)).toEqual(second);
        await expect.poll(() => invested(page)).toBe(0);
      }

      // Rechargement, puis retour en arrière : le round 2 ne se paie pas deux fois.
      await reload(gm.page);
      await gm.page.locator('#sidebar [data-tab="combat"]').first().click();
      await goBack(gm.page, combat);
      await combat.activate(player.page, HERO);
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      expect(await points(gm.page)).toEqual(second);

      // Plus rien pour payer : l'infusion sur soi finit ; l'extérieure garde ses points malgré l'investiture à 0.
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      await expect.poll(() => points(gm.page)).toEqual({ lent: 2 });
      for (const [round, left] of [
        [4, 1],
        [5, 1],
        [6, 1],
      ] as const) {
        await combat.nextRound();
        await combat.activate(player.page, HERO);
        expect([round, await points(gm.page)]).toEqual([round, { lent: left }]);
      }
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      await expect.poll(() => points(gm.page)).toEqual({});
      await combat.end();
    },
  );

  test(
    `${label}, en auto : l’auteur mort, puis retiré du suivi, ses infusions se vident encore`,
    {
      tag: [...tag],
    },
    async ({ gm, player }) => {
      await automate(gm.page, 'auto');
      await invest(gm.page, 3);
      const combat = await seat(gm.page, player.page);
      await combat.start();
      await combat.activate(player.page, HERO);
      await infuse(gm.page, 'mort', FOE, 2);
      await infuse(gm.page, 'retire', FOE, 4);
      await infuse(gm.page, 'gratuit', ALLY, 2, { free: 'always' });
      await combat.activate(gm.page, FOE);
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      await answer(player.page, combat);
      await expect.poll(async () => (await points(gm.page)).mort).toBe(1);
      // Gratuit tant qu'il a de l'investiture.
      expect(await points(gm.page)).toEqual({ mort: 1, retire: 3, gratuit: 2 });
      await infuse(gm.page, 'dernier', FOE, 2);

      await gm.page.evaluate(
        ([id, hero]) => game.modules.get(id).api.states.apply(game.actors.getName(hero), 'dead'),
        [MODULE_ID, HERO] as const,
      );
      await expect.poll(() => points(gm.page)).toEqual({ mort: 1, retire: 3, dernier: 2 });
      // Posée dans le round de sa mort, à deux points : encore deux rounds entiers.
      await combat.nextRound();
      expect(await points(gm.page)).toEqual({ mort: 1, retire: 3, dernier: 2 });
      await combat.nextRound();
      await expect.poll(() => points(gm.page)).toEqual({ retire: 2, dernier: 1 });

      await gm.page.evaluate(
        (id) => game.combat.deleteEmbeddedDocuments('Combatant', [id]),
        combat.ids[0]!,
      );
      await combat.wait();
      await combat.nextRound();
      await expect.poll(() => points(gm.page)).toEqual({ retire: 1 });
      await combat.end();
      // Hors rencontre, rien ne se dépense.
      expect(await points(gm.page)).toEqual({ retire: 1 });
    },
  );
}

test('en auto, la fenêtre du début du tour réinfuse avant la dépense ; sans réponse, elle part à la fin du tour', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 3);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, 'un', FOE, 1);
  await infuse(gm.page, 'deux', FOE, 2);
  await infuse(gm.page, 'soi', 'self');

  // Remise à 2, puis dépensée : elle survit. L'investiture paie 1 de réinfusion et 1 pour soi.
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await answer(player.page, combat, { 0: 1 });
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 1, soi: null });
  await expect.poll(() => invested(gm.page)).toBe(1);

  // Jamais plus que l'investiture.
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await answer(player.page, combat, { 0: 9, 1: 9 });
  await expect.poll(() => points(gm.page)).toEqual({ un: 1 });
  await expect.poll(() => invested(gm.page)).toBe(0);

  // Sans réponse : la fin du tour ferme la fenêtre et fait la dépense.
  await invest(gm.page, 2);
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await expect(windowOf(player.page)).toHaveCount(1);
  expect(await points(gm.page)).toEqual({ un: 1 });
  await combat.activate(gm.page, FOE);
  await expect(windowOf(player.page)).toHaveCount(0);
  await expect.poll(() => points(gm.page)).toEqual({});
  expect(await invested(gm.page)).toBe(2);
  await combat.end();
});

test('en manuel : annoncée une fois par tour, payée par qui clique, une seule fois', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'manual');
  await invest(gm.page, 3);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, 'deux', FOE, 2);
  await infuse(gm.page, 'lent', FOE, 2, { every: 2 });
  await infuse(gm.page, 'lien', FOE, 2, { free: 'ask' });
  await record(gm.page);
  await gm.page.evaluate((id) => {
    const g = globalThis as any;
    g.__due = [];
    g.__ces.hooks.push([
      `${id}.rule`,
      Hooks.on(`${id}.rule`, (event: any) => {
        if (event.phase === 'due') g.__due.push(event);
      }),
    ]);
  }, MODULE_ID);
  const due = () =>
    gm.page.evaluate(
      () =>
        (globalThis as any).__due
          .splice(0)
          .map(({ request, label }: any) => ({ request, label })) as {
          request: any;
          label: string;
        }[],
    );
  const run = (page: Page, request: object) =>
    page.evaluate(
      async ([id, request]) =>
        ((await game.modules.get(id).api.rules.run(request))?.phase as string) ?? null,
      [MODULE_ID, request] as const,
    );

  await combat.nextRound();
  await combat.activate(player.page, HERO);
  const [normal, unsure, ...others] = await due();
  expect(others).toEqual([]);
  expect([normal!.request.data.infusions.length, normal!.request.data.ask]).toEqual([1, undefined]);
  expect([unsure!.request.data.infusions.length, unsure!.request.data.ask]).toEqual([1, true]);
  const before = { deux: 2, lent: 2, lien: 2 };
  expect(await points(gm.page)).toEqual(before);
  expect(await windowOf(player.page).count()).toBe(0);

  // Un round à venir ne se paie pas d'avance.
  const forged = {
    ...normal!.request,
    data: { ...normal!.request.data, round: 99 },
  };
  expect(await run(player.page, forged)).toBeNull();
  expect(await run(player.page, normal!.request)).toBe('done');
  expect(await run(gm.page, normal!.request)).toBeNull();
  await expect.poll(() => points(gm.page)).toEqual({ ...before, deux: 1 });

  // Round 3 : la cadence de deux rounds tombe ; la carte du lien, laissée de côté, ne s'accumule pas.
  await combat.nextRound();
  expect(await due()).toEqual([]);
  await combat.activate(player.page, HERO);
  const [third, bond] = await due();
  expect(third!.request.data.infusions).toHaveLength(2);
  expect(await run(player.page, third!.request)).toBe('done');
  expect(await run(player.page, bond!.request)).toBe('done');
  await expect.poll(() => points(gm.page)).toEqual({ lent: 1, lien: 1 });
  expect(
    (await taken(gm.page)).filter((line) => line.startsWith('rule infusion.upkeep done')),
  ).toHaveLength(3);
  await combat.end();
});
