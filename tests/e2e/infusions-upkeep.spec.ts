// La dépense des infusions au début du tour de leur auteur (règle `infusion.upkeep`, docs/api.md, § 11), dans une vraie
// rencontre : avec le système seul, puis avec Advanced Encounters.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, taken } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { MODULE_ID } from './world';

/** La règle, et des infusions qui se réinfusent d'où l'on est : les jetons sont loin l'un de l'autre. */
const automate = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(
    async ([id, mode]) => {
      await game.settings.set(id, 'automation', { default: mode, rules: {} });
      await game.settings.set(id, 'infusionsInReach', false);
    },
    [MODULE_ID, mode] as const,
  );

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

const REINFUSE = /reinfuse|réinfuser/i;

const windowOf = (page: Page) => page.locator('dialog.ces-reinfuse, .application.ces-reinfuse');

/** L'identifiant de l'infusion de cette surge. */
const idOf = (page: Page, surge: string): Promise<string> =>
  page.evaluate(
    ({ id, hero, surge }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(hero))
        .find((each: any) => each.surge === surge).id as string,
    { id: MODULE_ID, hero: HERO, surge },
  );

/** Choisit l'infusion à prolonger, par sa surge, et combien y remettre. */
async function pick(page: Page, surge: string, value: number) {
  const window = windowOf(page);
  await window.locator(`input[name="pick"][value="${await idOf(page, surge)}"]`).check();
  await window.locator('input[name="points"]').fill(String(value));
}

/** Répond à la fenêtre ; `illusions` : les points à remettre, par rang ; `stop` : arrêter celles sur soi. */
async function answer(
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
  await answer(player.page, combat, { one: ['un', 1] });
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 1, soi: null });
  await expect.poll(() => invested(gm.page)).toBe(1);

  // Décochée, celle sur soi finit sans rien coûter ; et jamais plus que l'investiture.
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await answer(player.page, combat, { one: ['un', 9], stop: true });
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

test('la fenêtre s’ouvre pour une infusion sur soi seule ; cochée, elle passe avant les points à remettre', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 3);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, 'soi', 'self');
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await expect(windowOf(player.page).locator('input[type="checkbox"]')).toBeChecked();
  await expect(windowOf(player.page).locator('input[type="number"]')).toHaveCount(0);
  await answer(player.page, combat);
  await expect.poll(() => invested(gm.page)).toBe(2);

  await infuse(gm.page, 'un', FOE, 1);
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  // Le porteur distingue deux infusions de même nom.
  await expect(windowOf(player.page)).toContainText(FOE);
  await expect(windowOf(player.page).locator('input[name="points"]')).toBeDisabled();
  await pick(player.page, 'un', 9);
  await expect(windowOf(player.page).locator('.ces-left')).toContainText('0');
  await answer(player.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({ soi: null, un: 1 });
  await expect.poll(() => invested(gm.page)).toBe(0);

  // Rien à poursuivre et tout hors de portée : la fenêtre s'ouvre pour le dire, sans rien laisser saisir.
  await invest(gm.page, 3);
  await gm.page.evaluate(
    async ([id, hero]) => {
      await game.settings.set(id, 'infusionsInReach', true);
      const { infusions } = game.modules.get(id).api;
      const own = infusions.by(game.actors.getName(hero)).find((each: any) => each.points === null);
      await infusions.end(own.id);
    },
    [MODULE_ID, HERO] as const,
  );
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await expect(windowOf(player.page)).toContainText(/out of range|hors de portée/);
  await expect(windowOf(player.page).locator('input[name="points"]')).toBeDisabled();
  await expect(windowOf(player.page).locator('input[name="pick"]').nth(1)).toBeDisabled();
  await answer(player.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({});
  expect(await invested(gm.page)).toBe(3);
  await combat.end();
});

test(
  'Advanced Encounters compte une action pour l’infusion prolongée, une seule gratuite pour deux illusions, et de nouveau dans le tour',
  { tag: ['@encounters'] },
  async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    await invest(gm.page, 5);
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await combat.activate(player.page, HERO);
    await infuse(gm.page, 'grv', FOE, 2);
    await infuse(gm.page, 'adh', FOE, 2);
    await infuse(gm.page, 'ill', FOE, 2);
    await infuse(gm.page, 'ill', ALLY, 2);
    /** Les actions qui restent au personnage, et ses actions gratuites. */
    const actions = (page: Page) =>
      page.evaluate((id) => {
        const combatant = game.combat.combatants.get(id);
        const left = combatant.actionsAvailableGroups.reduce(
          (sum: number, group: any) => sum + group.remaining,
          0,
        );
        return [left as number, combatant.freeActionsUsed.length as number];
      }, combat.ids[0]!);
    await combat.nextRound();
    await combat.activate(player.page, HERO);
    const [before] = await actions(gm.page);
    const cards = () => gm.page.evaluate(() => game.messages.size as number);
    const said = await cards();
    await answer(player.page, combat, { one: ['grv', 1], illusions: [1, 1] });
    const all = () =>
      gm.page.evaluate(
        ([id, hero]) =>
          game.modules
            .get(id)
            .api.infusions.by(game.actors.getName(hero))
            .map((each: any) => each.points as number),
        [MODULE_ID, HERO] as const,
      );
    await expect.poll(all).toEqual([2, 1, 2, 2]);
    expect(await cards()).toBe(said + 2);
    for (const page of [gm.page, player.page]) {
      await expect.poll(() => actions(page)).toEqual([before! - 1, 1]);
    }

    // Le même tour, depuis la fiche : de nouveau permis, pour une nouvelle action, et sans marque.
    await player.page.evaluate((hero) => game.actors.getName(hero).sheet.render(true), HERO);
    const sheet = player.page.locator('.application.sheet.actor').last();
    await sheet.locator('nav [data-tab="effects"]').first().click();
    const row = sheet.locator(`.ces-infusion[data-infusion="${await idOf(player.page, 'grv')}"]`);
    await row.getByRole('button', { name: REINFUSE }).click();
    await expect(windowOf(player.page).locator('.ces-ends:not([hidden])')).toHaveCount(0);
    await windowOf(player.page).locator('button[data-action="ok"]').click();
    await expect.poll(all).toEqual([3, 1, 2, 2]);
    await expect.poll(() => actions(gm.page)).toEqual([before! - 2, 1]);
    await combat.end();
  },
);

test('l’action « Réinfuser » : radios puis liste, « Aucune » ne coûte rien, une seule infusion à la fois', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'manual');
  await invest(gm.page, 3);
  await gm.page.evaluate(
    async ([id, hero]) => {
      const actions = await game.packs.get(`${id}.actions`).getDocuments();
      const action = actions.find((each: any) => each.system.id === 'ces-reinfuse');
      await game.actors.getName(hero).createEmbeddedDocuments('Item', [action.toObject()]);
    },
    [MODULE_ID, HERO] as const,
  );
  const cards = () => gm.page.evaluate(() => game.messages.size as number);
  const before = await cards();
  const click = async () => {
    const uuid = await player.page.evaluate(async (hero) => {
      const actor = game.actors.getName(hero);
      await actor.sheet.render(true);
      return [...actor.items].find((item: any) => item.system.id === 'ces-reinfuse').uuid as string;
    }, HERO);
    const sheet = player.page.locator('.application.sheet.actor').last();
    await sheet.locator('nav [data-tab="actions"]').first().click();
    await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
  };
  // Rien d'infusé : un avertissement, et l'action n'est pas utilisée.
  await click();
  await expect(player.page.locator('.notification.warning').last()).toBeVisible();
  expect(await cards()).toBe(before);

  await infuse(gm.page, 'un', FOE, 1);
  await infuse(gm.page, 'deux', FOE, 2);
  await click();
  await expect(windowOf(player.page)).toHaveCount(1);
  // « Aucune » d'abord, sans flèche ; les autres avec la flèche d'une action.
  const choices = windowOf(player.page).locator('label.ces-choice');
  await expect(choices).toHaveCount(3);
  await expect(choices.first().locator('input')).toBeChecked();
  await expect(choices.first().locator('.ces-cost')).toHaveCount(0);
  await expect(choices.nth(1).locator('.ces-cost')).toHaveText('▶');
  await expect(windowOf(player.page).getByRole('radio', { name: /(1 action).* : / })).toHaveCount(
    2,
  );
  await windowOf(player.page).locator('button[data-action="ok"]').click();
  await expect(windowOf(player.page)).toHaveCount(0);
  await settled(player.page, gm.page);
  expect([await cards(), await invested(gm.page)]).toEqual([before, 3]);

  // Au clavier : la flèche choisit, Entrée valide.
  await click();
  await windowOf(player.page).locator('input[name="pick"]').first().focus();
  await player.page.keyboard.press('ArrowDown');
  await player.page.keyboard.press('ArrowDown');
  await expect(windowOf(player.page).locator('input[name="pick"]').nth(2)).toBeChecked();
  await windowOf(player.page).locator('input[name="points"]').fill('2');
  await player.page.keyboard.press('Enter');
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 4 });
  await expect.poll(() => invested(gm.page)).toBe(1);
  await expect.poll(cards).toBe(before + 1);

  // À cinq : une liste, mêmes choix, même flèche. Hors rencontre, pas de limite de tour.
  for (const surge of ['trois', 'quatre', 'cinq']) await infuse(gm.page, surge, FOE, 1);
  await click();
  const select = windowOf(player.page).locator('select[name="pick"]');
  await expect(select.locator('option')).toHaveCount(6);
  await expect(select.locator('option').first()).toHaveText(/^(None|Aucune)$/);
  for (const option of (await select.locator('option').all()).slice(1)) {
    await expect(option).toHaveText(/^▶ /);
  }
  await expect(select).toHaveValue('');
  await select.selectOption(await idOf(player.page, 'cinq'));
  await windowOf(player.page).locator('button[data-action="ok"]').click();
  await expect.poll(async () => (await points(gm.page)).cinq).toBe(2);
  await expect.poll(() => invested(gm.page)).toBe(0);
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

test('au début du tour, ce qui finirait est marqué et le reste, et la marque suit la saisie', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 3);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, 'un', FOE, 1);
  await infuse(gm.page, 'trois', FOE, 3);
  await infuse(gm.page, 'soi', 'self');
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  const marked = async (surge: string) =>
    windowOf(player.page).locator(`[data-ends="${await idOf(player.page, surge)}"]`);
  await expect(await marked('un')).toBeVisible();
  await expect(await marked('un')).toHaveText(/will end|finira/);
  await expect(await marked('trois')).toBeHidden();
  await expect(await marked('soi')).toBeHidden();
  await pick(player.page, 'un', 1);
  await expect(await marked('un')).toBeHidden();
  await windowOf(player.page).locator('input[type="checkbox"]').uncheck();
  await expect(await marked('soi')).toBeVisible();
  await windowOf(player.page).locator('input[type="checkbox"]').check();
  await answer(player.page, combat);
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, trois: 2, soi: null });
  await combat.end();
});

test('le MJ prolonge depuis la fiche, l’infusion du bouton déjà choisie : 3 points d’un coup', async ({
  gm,
}) => {
  await automate(gm.page, 'manual');
  await invest(gm.page, 4);
  await infuse(gm.page, 'un', FOE, 1);
  await infuse(gm.page, 'deux', FOE, 2);
  await gm.page.evaluate((name) => game.actors.getName(name).sheet.render(true), HERO);
  const sheet = gm.page.locator('.application.sheet.actor').last();
  await sheet.locator('nav [data-tab="effects"]').first().click();
  const id = await idOf(gm.page, 'deux');
  await sheet
    .locator(`.ces-infusion[data-infusion="${id}"]`)
    .getByRole('button', { name: REINFUSE })
    .click();
  await expect(windowOf(gm.page).locator(`input[name="pick"][value="${id}"]`)).toBeChecked();
  await windowOf(gm.page).locator('input[name="points"]').fill('3');
  await windowOf(gm.page).locator('button[data-action="ok"]').click();
  await expect.poll(() => points(gm.page)).toEqual({ un: 1, deux: 5 });
  await expect.poll(() => invested(gm.page)).toBe(1);
});
