// Un effet qui dure autant de rounds que les rangs de qui utilise l'action, et que l'action maintient (issue #55) : la
// pose, la fin au tour du porteur, la fenêtre du début du tour, la réutilisation, « Décider plus tard », le manuel, la
// fin par l'action contraire. Actions fictives, décrites par le catalogue ou par les données de l'objet.
import type { Page } from '@playwright/test';
import { FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { automate, button, cards, later, tab, windowOf } from './upkeep';
import { MODULE_ID } from './world';

const TAP = 'essai-puiser';
const STORE = 'essai-stocker';
const WRITTEN = 'essai-ecrite';
const EFFECT = 'Ouïe fine';

test.afterEach(async ({ gm }) => stopRecording(gm.page));

/** Le contenu qu'on ne modifie pas, inscrit comme le ferait un autre module : dans chaque page. */
const register = (page: Page) =>
  page.evaluate(
    ({ id, TAP, STORE }) =>
      game.modules.get(id).api.catalog.register('ces-banc', {
        [TAP]: {
          applies: [
            {
              status: 'enhanced',
              target: 'self',
              on: 'use',
              value: { attribute: 'str', amount: 1 },
              duration: { value: { ranks: 'ath' }, units: 'rounds' },
            },
          ],
          maintain: { cost: { type: 'fre' } },
        },
        [STORE]: { removes: [{ status: 'enhanced', from: 'self', by: TAP }] },
      }),
    { id: MODULE_ID, TAP, STORE },
  );

interface Given {
  mode?: 'manual' | 'auto';
  ranks?: number;
  name?: string;
  /** L'action coûte 1 de concentration. */
  paid?: boolean;
}

/** Les trois actions, chez ce personnage, avec ses rangs. */
async function prepare(
  gm: Page,
  player: Page,
  { mode = 'auto', ranks = 2, name = HERO, paid = true }: Given = {},
) {
  await automate(gm, mode);
  for (const page of [gm, player]) await register(page);
  await gm.evaluate(
    async ({ id, name, ranks, paid, ids, effect }) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.skills.ath.rank': ranks, 'system.resources.foc.value': 4 });
      const consumption = [
        {
          type: 'resource',
          resource: 'foc',
          value: { min: 1, max: 1, actual: 1 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ];
      const action = (systemId: string, more: object = {}) => ({
        name: systemId,
        type: 'action',
        system: {
          id: systemId,
          activation: {
            type: 'utility',
            cost: { type: 'act', value: 1 },
            ...(paid ? { consumption } : {}),
          },
        },
        ...more,
      });
      const [tap, store, written] = ids;
      await actor.createEmbeddedDocuments('Item', [
        action(tap!),
        action(store!),
        action(written!, {
          flags: { [id]: { action: { maintain: { cost: { type: 'fre' } } } } },
          effects: [
            {
              name: effect,
              transfer: false,
              flags: {
                [id]: {
                  apply: {
                    target: 'self',
                    on: 'use',
                    duration: { value: { ranks: 'ath' }, units: 'rounds' },
                  },
                },
              },
            },
          ],
        }),
      ]);
    },
    { id: MODULE_ID, name, ranks, paid, ids: [TAP, STORE, WRITTEN], effect: EFFECT },
  );
  await settled(gm, player);
}

/** La dépense que le système demande : acceptée, ou abandonnée. */
async function pay(page: Page, accept = true) {
  const ok = page.getByRole('button', { name: 'Continue' });
  await expect(ok).toBeVisible();
  if (accept) await ok.click();
  else await page.locator('.application:has(button:text-is("Continue"))').last().press('Escape');
  await expect(ok).toHaveCount(0);
}

/** Depuis la fiche, à la souris. */
async function useFromSheet(page: Page, systemId: string) {
  const { sheetId, uuid } = await page.evaluate(
    async ({ name, systemId }) => {
      const actor = game.actors.getName(name);
      await actor.sheet.render(true);
      const item = [...actor.items].find((each: any) => each.system.id === systemId) as any;
      return { sheetId: actor.sheet.id as string, uuid: item.uuid as string };
    },
    { name: HERO, systemId },
  );
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
  await pay(page);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);
}

async function use(page: Page, systemId: string, { name = HERO, paid = true }: Given = {}) {
  await page.evaluate(
    ({ name, systemId }) => {
      const actor = game.actors.getName(name);
      void actor.useItem([...actor.items].find((each: any) => each.system.id === systemId));
    },
    { name, systemId },
  );
  if (paid) await pay(page);
}

/** La durée de chaque effet posé par une action, en rounds. */
const lasting = (page: Page, name = HERO) =>
  page.evaluate(
    ({ id, name }) =>
      [...game.actors.getName(name).effects]
        .filter((effect: any) => effect.flags[id]?.maintain)
        .map(
          (effect: any) =>
            (effect.flags[id].duration?.value ?? effect.duration.value) as number | null,
        ),
    { id: MODULE_ID, name },
  );

const focus = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.foc.value as number, HERO);

/** Ce que l'API dit de l'action : son coût du moment. */
const costOf = (page: Page) =>
  page.evaluate(
    ({ id, name, TAP }) => {
      const item = [...game.actors.getName(name).items].find((each: any) => each.system.id === TAP);
      return (game.modules.get(id).api.catalog.find(item).cost ?? null) as object | null;
    },
    { id: MODULE_ID, name: HERO, TAP },
  );

type Combat = Awaited<ReturnType<typeof seat>>;

/** Valide la fenêtre du début du tour. */
async function decide(
  page: Page,
  combat: Combat,
  { keep, paid = true, accept = true }: { keep: boolean; paid?: boolean; accept?: boolean },
) {
  const window = windowOf(page);
  await expect(window).toHaveCount(1);
  const box = window.locator('input[type="checkbox"]');
  await expect(box).toHaveCount(1);
  await expect(box).not.toBeChecked();
  const ends = window.locator('[data-ends]');
  await expect(ends).toBeVisible();
  if (keep) {
    await box.check();
    await expect(ends).toBeHidden();
  }
  await window.locator('button[data-action="ok"]').click();
  await expect(window).toHaveCount(0);
  if (keep && paid) await pay(page, accept);
  await combat.wait();
}

const speed = async (gm: Page, combat: Combat, name: string, wanted: 'fast' | 'slow') => {
  await gm.evaluate(
    async ({ name, wanted }) => {
      const combatant = game.combat.combatants.find((other: any) => other.name === name);
      if (combatant.turnSpeed !== wanted) await combatant.toggleTurnSpeed();
    },
    { name, wanted },
  );
  await combat.wait();
};

for (const [label, tags] of [
  ['système seul', []],
  ['Advanced Encounters', ['@encounters']],
] as const) {
  test(
    `${label} : autant de rounds que de rangs, puis la fenêtre du tour : maintenu, puis fini`,
    { tag: [...tags] },
    async ({ gm, player }) => {
      await prepare(gm.page, player.page);
      const combat = await seat(gm.page, player.page);
      await combat.start();
      await combat.activate(player.page, HERO);
      expect(await costOf(player.page)).toBeNull();
      await useFromSheet(player.page, TAP);
      await expect.poll(() => lasting(gm.page)).toEqual([2]);
      await combat.wait();
      expect(await focus(gm.page)).toBe(3);
      expect(await costOf(player.page)).toEqual({ type: 'fre' });

      await combat.nextRound();
      await combat.activate(player.page, HERO);
      expect(await windowOf(player.page).count()).toBe(0);

      // Le dernier round : ni son début, ni le tour d'une phase plus tardive ne finissent l'effet avant ce tour.
      await combat.nextRound();
      await combat.activate(gm.page, FOE);
      expect(await lasting(gm.page)).toEqual([2]);
      await combat.activate(player.page, HERO);
      await expect(windowOf(player.page)).toContainText(TAP);
      // Aucune infusion : rien ne parle d'investiture.
      expect(await windowOf(player.page).locator('.ces-left').count()).toBe(0);
      expect(await windowOf(gm.page).count()).toBe(0);
      await decide(player.page, combat, { keep: true });
      await expect.poll(() => lasting(gm.page)).toEqual([4]);
      expect(await focus(gm.page)).toBe(2);

      await combat.nextRound();
      await combat.activate(player.page, HERO);
      expect(await windowOf(player.page).count()).toBe(0);
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      await record(gm.page);
      await decide(player.page, combat, { keep: false });
      await expect.poll(() => lasting(gm.page)).toEqual([]);
      expect(await taken(gm.page)).toContain(`state enhanced removed duration ${HERO}`);
      expect(await focus(gm.page)).toBe(2);
      await combat.end();
    },
  );

  test(
    `${label} : en manuel, une annonce et pas de fenêtre ; l’effet dure jusqu’à la fin de ce tour`,
    { tag: [...tags] },
    async ({ gm, player }) => {
      await prepare(gm.page, player.page, { mode: 'manual', ranks: 1 });
      const combat = await seat(gm.page, player.page);
      await combat.start();
      await combat.activate(player.page, HERO);
      // En manuel, l'usage est annoncé : on le joue comme le ferait une carte.
      await use(player.page, TAP);
      await combat.wait();
      const run = (rule: string) =>
        player.page.evaluate(
          ({ id, name, rule, TAP }) => {
            const actor = game.actors.getName(name);
            const item = [...actor.items].find((each: any) => each.system.id === TAP) as any;
            const data = { item: item.uuid, targets: [] };
            void game.modules.get(id).api.rules.run({ rule, actor: actor.uuid, data });
          },
          { id: MODULE_ID, name: HERO, rule, TAP },
        );
      await run('action.use');
      await expect.poll(() => lasting(gm.page)).toEqual([1]);

      await record(gm.page);
      await combat.nextRound();
      await combat.activate(player.page, HERO);
      const due = `rule action.maintain due ${HERO}`;
      expect((await taken(gm.page)).filter((line) => line === due)).toHaveLength(1);
      expect(await windowOf(player.page).count()).toBe(0);
      expect(await lasting(gm.page)).toEqual([1]);
      await run('action.maintain');
      await pay(player.page);
      await expect.poll(() => lasting(gm.page)).toEqual([2]);
      await combat.wait();
      expect(await focus(gm.page)).toBe(2);

      await combat.nextRound();
      await combat.activate(player.page, HERO);
      expect(await lasting(gm.page)).toEqual([2]);
      await combat.activate(gm.page, FOE);
      expect(await lasting(gm.page)).toEqual([]);
      await combat.end();
    },
  );
}

test('réutilisée avant la fin, l’action prolonge son effet, écrit sur l’objet ou au catalogue', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, { ranks: 1 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await use(player.page, TAP);
  await expect.poll(() => lasting(gm.page)).toEqual([1]);
  await combat.wait();
  // Les rangs sont relus.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.skills.ath.rank': 2 }),
    HERO,
  );
  await use(player.page, TAP);
  await expect.poll(() => lasting(gm.page)).toEqual([3]);
  await combat.wait();
  await use(player.page, WRITTEN);
  await expect.poll(() => lasting(gm.page)).toEqual([3, 2]);
  await combat.wait();
  await use(player.page, WRITTEN);
  await expect.poll(() => lasting(gm.page)).toEqual([3, 4]);
  await combat.wait();
  expect(await focus(gm.page)).toBe(0);

  // Un tour où rien ne finit n'ouvre rien ; le rang 3 finit le premier, seul dans la fenêtre.
  for (const round of [2, 3]) {
    await combat.nextRound();
    await combat.activate(player.page, HERO);
    expect(await windowOf(player.page).count(), `round ${round}`).toBe(0);
  }
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await expect(windowOf(player.page)).not.toContainText(EFFECT);
  await decide(player.page, combat, { keep: false });
  await expect.poll(() => lasting(gm.page)).toEqual([4]);
  await combat.end();
  expect(await lasting(gm.page)).toEqual([]);
});

test('« Décider plus tard » : la carte rouvre la fenêtre ; sans décision, l’effet finit avec le tour', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, { ranks: 1 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await use(player.page, TAP);
  await combat.wait();

  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await later(player.page);
  await tab(player.page, 'chat');
  await expect(cards(player.page)).toHaveCount(1);
  await expect(cards(player.page)).toContainText(TAP);
  expect(await lasting(gm.page)).toEqual([1]);
  await button(player.page).click();
  await decide(player.page, combat, { keep: true });
  await expect.poll(() => lasting(gm.page)).toEqual([2]);
  await expect(button(player.page)).toBeDisabled();

  await tab(player.page, 'combat');
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await later(player.page);
  await tab(player.page, 'chat');
  await expect(cards(player.page)).toHaveCount(2);
  await combat.activate(gm.page, FOE);
  expect(await lasting(gm.page)).toEqual([]);
  await expect(cards(player.page).last()).toContainText(/not maintained|non maintenu/);
  await expect(button(player.page).last()).toBeDisabled();
  await combat.end();
});

test('un paiement abandonné ne maintient rien : l’effet finit', async ({ gm, player }) => {
  await prepare(gm.page, player.page, { ranks: 1 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await use(player.page, TAP);
  await combat.wait();
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  await decide(player.page, combat, { keep: true, accept: false });
  await expect.poll(() => lasting(gm.page)).toEqual([]);
  expect(await focus(gm.page)).toBe(3);
  await combat.end();
});

test('un tour plus tôt que celui de la pose : refusé, l’effet dure jusqu’à sa phase', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, { ranks: 1 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await speed(gm.page, combat, HERO, 'slow');
  await speed(gm.page, combat, FOE, 'slow');
  await combat.activate(player.page, HERO);
  await use(player.page, TAP);
  await combat.wait();
  await combat.nextRound();
  await speed(gm.page, combat, HERO, 'fast');
  await combat.activate(player.page, HERO);
  await decide(player.page, combat, { keep: false });
  expect(await lasting(gm.page)).toEqual([1]);
  await combat.activate(gm.page, FOE);
  expect(await lasting(gm.page)).toEqual([]);
  await combat.end();
});

test('inconscient, le porteur ne décide rien : pas de fenêtre, la fin de la règle', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, { ranks: 1 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await use(player.page, TAP);
  await combat.wait();
  await gm.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('unconscious', { active: true }),
    HERO,
  );
  await combat.nextRound();
  await combat.activate(player.page, HERO);
  expect(await windowOf(player.page).count()).toBe(0);
  expect(await lasting(gm.page)).toEqual([]);
  await combat.end();
});

test('l’action contraire retire l’état que l’autre a posé, et lui seul', async ({ gm, player }) => {
  await prepare(gm.page, player.page);
  await gm.page.evaluate(
    async ({ id, name }) => {
      const done = await game.modules
        .get(id)
        .api.states.apply(game.actors.getName(name), 'enhanced', {
          value: { attribute: 'spd', amount: 1 },
        });
      if (!done.ok) throw new Error(done.refused);
    },
    { id: MODULE_ID, name: HERO },
  );
  const strength = () =>
    gm.page.evaluate((name) => {
      const actor = game.actors.getName(name);
      const count = [...actor.effects].filter((effect: any) => effect.statuses.has('enhanced'));
      return count.length as number;
    }, HERO);
  await use(player.page, TAP);
  await expect.poll(strength).toBe(2);
  await use(player.page, STORE);
  await expect.poll(strength).toBe(1);
  await settled(gm.page, player.page);
  expect(await strength()).toBe(1);
  expect(await lasting(gm.page)).toEqual([]);
});

test(
  'Advanced Encounters : un boss décide à chacun de ses tours, chez le MJ',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await gm.page.evaluate(
      (name) => game.actors.getName(name).update({ 'system.role': 'boss' }),
      FOE,
    );
    const given = { ranks: 1, name: FOE, paid: false };
    await prepare(gm.page, player.page, given);
    const combat = await seat(gm.page, player.page);
    await expect(gm.page.locator('#combat li.combatant').filter({ hasText: FOE })).toHaveCount(2);
    await combat.start();
    await combat.activate(gm.page, FOE, 0);
    await combat.activate(gm.page, FOE, 1);
    await use(gm.page, TAP, given);
    await expect.poll(() => lasting(gm.page, FOE)).toEqual([1]);
    await combat.wait();

    await combat.nextRound();
    await combat.activate(gm.page, FOE, 0);
    await decide(gm.page, combat, { keep: false });
    expect(await lasting(gm.page, FOE)).toEqual([1]);
    await combat.activate(gm.page, FOE, 1);
    await decide(gm.page, combat, { keep: true, paid: false });
    await expect.poll(() => lasting(gm.page, FOE)).toEqual([2]);
    expect(await windowOf(player.page).count()).toBe(0);
    await combat.end();
  },
);
