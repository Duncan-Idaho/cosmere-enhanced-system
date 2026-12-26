// Foundry 14 : une durée finit seule au bon moment, avec le système seul et avec Advanced Encounters, boss à deux tours
// compris ; l'état est retiré et sa fin annoncée. En Foundry 13, rien n'est demandé ni compté.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const V14 = process.env.E2E_GENERATION === '14';
const names = { id: MODULE_ID, ...WORLD };

test.afterEach(async ({ gm }) => stopRecording(gm.page));

/** Pose un état par l'API ; `of` : le combattant dont les tours comptent. */
const pose = (page: Page, status: string, duration: object, of?: string, on = HERO) =>
  page.evaluate(
    async ({ id, status, duration, of, on }) => {
      const combatant = of && game.combat.combatants.find((other: any) => other.name === of).id;
      const done = await game.modules.get(id).api.states.apply(game.actors.getName(on), status, {
        duration,
        ...(combatant ? { start: { combatant } } : {}),
      });
      if (!done.ok) throw new Error(`${status} : ${done.refused}`);
    },
    { id: MODULE_ID, status, duration, of, on },
  );

const turns = (value: number, expiry: string) => ({ value, units: 'turns', expiry });

const states = (page: Page, name = HERO) =>
  page.evaluate((name) => [...game.actors.getName(name).statuses].sort() as string[], name);

const ended = (log: string[]) => log.filter((line) => line.startsWith('state '));

/** Les mêmes gestes avec les deux suivis. */
async function throughTurns(gm: Page, player: Page) {
  const combat = await seat(gm, player);
  await combat.start();
  await combat.activate(gm, FOE);
  await pose(gm, 'slowed', turns(0, 'turnEnd'), FOE);
  await pose(gm, 'stunned', turns(1, 'turnEnd'), FOE);
  await pose(gm, 'immobilized', turns(1, 'turnStart'), FOE);
  // Il n'a pas encore joué : son prochain tour est dans ce round.
  await pose(gm, 'disoriented', turns(1, 'turnEnd'), HERO);
  // Le personnage, premier de la liste : Foundry seul le croit en train de jouer à chaque nouveau round.
  await pose(gm, 'blind', turns(2, 'turnStart'), HERO);
  await settled(gm, player);
  await record(gm);

  await combat.activate(player, HERO);
  expect(ended(await taken(gm))).toEqual([`state slowed removed duration ${HERO}`]);
  await combat.activate(gm, ALLY);
  expect(ended(await taken(gm))).toEqual([`state disoriented removed duration ${HERO}`]);
  await combat.nextRound();
  expect(ended(await taken(gm))).toEqual([]);
  expect(await states(player)).toEqual(['blind', 'immobilized', 'stunned']);

  await combat.activate(gm, FOE);
  expect(ended(await taken(gm))).toEqual([`state immobilized removed duration ${HERO}`]);
  await combat.activate(player, HERO);
  expect(ended(await taken(gm))).toEqual([
    `state stunned removed duration ${HERO}`,
    `state blind removed duration ${HERO}`,
  ]);
  expect(await states(player)).toEqual([]);

  // Posé par le joueur pendant son tour ; le round suivant finit ce tour sans compter pour le prochain.
  await pose(player, 'slowed', turns(1, 'turnEnd'), HERO);
  // Le combattant attendu ne joue plus : l'état finit avec le round où il aurait dû jouer.
  await pose(gm, 'stunned', turns(1, 'turnEnd'), FOE);
  await combat.nextRound();
  expect(await states(gm)).toEqual(['slowed', 'stunned']);
  await combat.activate(player, HERO);
  await combat.nextRound();
  expect(await states(gm)).toEqual([]);

  // La rencontre finie, ses tours ne viendront plus ; un état sans durée reste.
  await pose(gm, 'slowed', turns(1, 'turnStart'), FOE);
  await pose(gm, 'blind', {});
  await combat.end();
  expect(await states(gm)).toEqual(['blind']);
}

test('système seul : chaque durée finit au tour dit', async ({ gm, player }) => {
  test.skip(!V14, 'durées comptées : Foundry 14');
  await throughTurns(gm.page, player.page);
});

test(
  'Advanced Encounters : chaque durée finit au tour dit',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    test.skip(!V14, 'durées comptées : Foundry 14');
    await throughTurns(gm.page, player.page);
  },
);

test(
  'Advanced Encounters : boss à deux tours, pose entre deux tours, effet d’un objet, effet créé sans l’API',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    test.skip(!V14, 'durées comptées : Foundry 14');
    await gm.page.evaluate(
      (name) => game.actors.getName(name).update({ 'system.role': 'boss' }),
      FOE,
    );
    const combat = await seat(gm.page, player.page);
    await expect(gm.page.locator('#combat li.combatant').filter({ hasText: FOE })).toHaveCount(2);
    await combat.start();

    // Entre deux tours : sans combattant dit, le tour du porteur compte.
    await pose(gm.page, 'slowed', { expiry: 'turnEnd' });
    await combat.activate(player.page, HERO);
    expect(await states(gm.page)).toEqual(['slowed']);
    // Porté par un objet : marqué, jamais supprimé.
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      const [item] = await actor.createEmbeddedDocuments('Item', [
        { name: 'Entrave d’essai', type: 'loot' },
      ]);
      // Avec un identifiant : le système refuse sinon un effet à un seul état.
      const effect = {
        _id: foundry.utils.randomID(),
        name: 'Entravé',
        transfer: true,
        statuses: ['restrained'],
        duration: { value: 0, units: 'rounds', expiry: 'turnEnd' },
        start: {
          time: game.time.worldTime,
          combat: game.combat.id,
          combatant: game.combat.combatant.id,
          round: game.combat.round,
          turn: game.combat.turn,
        },
      };
      await item.createEmbeddedDocuments('ActiveEffect', [effect], { keepId: true });
    }, HERO);
    expect(await states(gm.page)).toEqual(['restrained', 'slowed']);
    await record(gm.page);
    await combat.endTurn(player.page);
    expect(ended(await taken(gm.page)).sort()).toEqual([
      `state restrained suspended duration ${HERO}`,
      `state slowed removed duration ${HERO}`,
    ]);
    expect(
      await gm.page.evaluate((name) => {
        const item = game.actors.getName(name).items.getName('Entrave d’essai');
        return item.effects.map((effect: any) => effect.duration.expired as boolean);
      }, HERO),
    ).toEqual([true]);

    // Pendant le tour rapide du boss : son prochain tour est le lent, dans le même round.
    await combat.activate(gm.page, FOE, 0);
    await pose(gm.page, 'stunned', turns(1, 'turnEnd'), FOE);
    await pose(gm.page, 'immobilized', turns(2, 'turnEnd'), FOE);
    // Créé sans l'API : Foundry compterait les tours de tout le monde.
    await gm.page.evaluate(async (name) => {
      await game.actors.getName(name).createEmbeddedDocuments('ActiveEffect', [
        {
          name: 'Aveuglé',
          statuses: ['blind', 'disoriented'],
          duration: { value: 1, units: 'turns', expiry: 'turnStart' },
        },
      ]);
    }, HERO);
    await combat.activate(gm.page, FOE, 1);
    expect(await states(gm.page)).toEqual(['immobilized', 'stunned']);
    await combat.activate(gm.page, ALLY);
    expect(await states(gm.page)).toEqual(['immobilized']);
    await combat.nextRound();
    await combat.activate(gm.page, FOE, 0);
    expect(await states(gm.page)).toEqual(['immobilized']);
    await combat.activate(gm.page, FOE, 1);
    expect(await states(gm.page)).toEqual([]);
    await combat.end();
  },
);

test('hors rencontre, une durée en minutes finit avec le temps du monde ; remis, l’état reste', async ({
  gm,
}) => {
  test.skip(!V14, 'durées comptées : Foundry 14');
  await record(gm.page);
  await pose(gm.page, 'slowed', { value: 1, units: 'minutes' });
  const undo = gm.page.evaluate(
    (id) =>
      new Promise<any>((resolve) =>
        Hooks.once(`${id}.stateChange`, (change: any) => resolve(change.undo)),
      ),
    MODULE_ID,
  );
  await gm.page.evaluate(() => game.time.advance(30));
  await settled(gm.page);
  expect(await states(gm.page)).toEqual(['slowed']);
  await gm.page.evaluate(() => game.time.advance(31));
  await expect.poll(() => states(gm.page)).toEqual([]);
  expect(ended(await taken(gm.page))).toEqual([
    `state slowed applied manual ${HERO}`,
    `state slowed removed duration ${HERO}`,
  ]);

  await gm.page.evaluate(
    async ([id, undo]) => {
      await game.modules.get(id).api.states.restore(undo);
      await game.time.advance(60);
    },
    [MODULE_ID, await undo] as const,
  );
  await settled(gm.page);
  expect(await states(gm.page)).toEqual(['slowed']);
});

test('pose à la main pendant une rencontre : la fenêtre demande la fin', async ({ gm, player }) => {
  const combat = await seat(gm.page, player.page);
  const open = (page: Page) =>
    page.evaluate(async (name) => {
      const { sheet } = game.actors.getName(name);
      await sheet.render(true);
      sheet.setPosition({ left: 0, top: 0 });
      return sheet.id as string;
    }, HERO);
  const condition = async (page: Page, status: string) => {
    const sheet = page.locator(`[id="${await open(page)}"]`);
    await sheet.locator('nav [data-tab="effects"]').first().click();
    await sheet
      .locator(`.conditions-set [data-id="${status}"] [data-action="cycle-condition"]`)
      .click();
  };
  const dialog = (page: Page) => page.locator('.application.dialog:has(.ces-state-value)').last();
  const { page } = player;

  // Rencontre pas lancée : le clic du système.
  await condition(page, 'immobilized');
  await expect.poll(() => states(gm.page)).toEqual(['immobilized']);
  await expect(dialog(page)).toHaveCount(0);
  await condition(page, 'immobilized');
  await expect.poll(() => states(gm.page)).toEqual([]);

  await combat.start();
  await combat.activate(gm.page, FOE);
  if (!V14) {
    await condition(page, 'slowed');
    await expect.poll(() => states(gm.page)).toEqual(['slowed']);
    await expect(dialog(page)).toHaveCount(0);
    await page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);
    return;
  }

  // Annulée : rien. Puis jusqu'à la fin du tour de l'adversaire, proposé d'abord car c'est son tour.
  await condition(page, 'slowed');
  await dialog(page).locator('[data-action="cancel"]').click();
  await expect(dialog(page)).toHaveCount(0);
  await condition(page, 'slowed');
  await dialog(page).locator('select[name="end"]').selectOption('thisTurn');
  await dialog(page).locator('[data-action="add"]').click();
  await expect.poll(() => states(gm.page)).toEqual(['slowed']);
  await expect(dialog(page)).toHaveCount(0);

  // Un état à valeur demande les deux ; compté sur le tour du porteur.
  await condition(page, 'afflicted');
  await expect(dialog(page).locator('select[name="turnOf"] option:checked')).toHaveText(FOE);
  await dialog(page).locator('select[name="end"]').selectOption('nextTurnEnd');
  await dialog(page).locator('select[name="turnOf"]').selectOption({ label: HERO });
  await dialog(page).locator('[data-action="add"]').click();
  await expect.poll(() => states(gm.page)).toEqual(['afflicted', 'slowed']);
  await expect(dialog(page)).toHaveCount(0);
  expect(
    await gm.page.evaluate(({ character }) => {
      const effects = game.actors.getName(character).effects;
      return effects.map((effect: any) => effect.description as string).sort();
    }, names),
  ).toEqual([
    `<p>Ends: at the end of the turn (${FOE}), round 1</p>`,
    `<p>Ends: at the end of the turn (${HERO}), round 1</p>`,
  ]);

  // Un état qui a sa propre fin ne demande rien ; réglage coupé, aucun.
  await condition(page, 'prone');
  await expect.poll(() => states(gm.page)).toEqual(['afflicted', 'prone', 'slowed']);
  await expect(dialog(page)).toHaveCount(0);
  await gm.page.evaluate((id) => game.settings.set(id, 'askEnd', false), MODULE_ID);
  await settled(gm.page, page);
  await condition(page, 'stunned');
  await expect.poll(() => states(gm.page)).toContain('stunned');
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);

  await combat.activate(page, HERO);
  await combat.activate(gm.page, ALLY);
  expect(await states(gm.page)).toEqual(['prone', 'stunned']);
});

test('API pendant une rencontre : la fenêtre demande la fin d’un état simple, en Foundry 14', async ({
  gm,
  player,
}) => {
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(gm.page, FOE);
  const { page } = player;
  const manage = () =>
    page.evaluate(
      ({ id, character }) => {
        (globalThis as any).__managed = game.modules
          .get(id)
          .api.states.manage(game.actors.getName(character), 'slowed');
      },
      { id: MODULE_ID, character: HERO },
    );
  const answer = () => page.evaluate(async () => (await (globalThis as any).__managed) as boolean);
  const dialog = page.locator('.application.dialog:has(.ces-state-value)');

  await manage();
  if (V14) {
    await dialog.locator('select[name="end"]').selectOption('thisTurn');
    await dialog.locator('[data-action="add"]').click();
    expect(await answer()).toBe(true);
    await expect.poll(() => states(gm.page)).toEqual(['slowed']);
    await expect(dialog).toHaveCount(0);
    // Déjà posé, sans valeur : le clic de l'appelant le retire.
    await manage();
  }
  expect(await answer()).toBe(false);
  await expect(dialog).toHaveCount(0);
  if (!V14) return;

  await combat.activate(page, HERO);
  await expect.poll(() => states(gm.page)).toEqual([]);
  await gm.page.evaluate((id) => game.settings.set(id, 'askEnd', false), MODULE_ID);
  await settled(gm.page, page);
  await manage();
  expect(await answer()).toBe(false);
  await expect(dialog).toHaveCount(0);
});
