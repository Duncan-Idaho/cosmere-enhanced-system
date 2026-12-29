// Une durée finit seule au bon moment, avec le système seul et avec Advanced Encounters, boss à deux tours compris ; l'état
// est retiré et sa fin annoncée. Le même scénario dans les deux générations, sauf ce que seule la 14 sait faire : la
// fenêtre de durée de Foundry, le temps du monde et l'effet d'un objet.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID } from './world';

const V14 = process.env.E2E_GENERATION === '14';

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
  await throughTurns(gm.page, player.page);
});

test(
  'Advanced Encounters : chaque durée finit au tour dit',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await throughTurns(gm.page, player.page);
  },
);

test(
  'Advanced Encounters : boss à deux tours, pose entre deux tours, effet d’un objet, effet créé sans l’API',
  { tag: '@encounters' },
  async ({ gm, player }) => {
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
    // Porté par un objet : jamais supprimé ; marqué en Foundry 14, laissé tel quel en 13.
    await gm.page.evaluate(
      async ([name, id]) => {
        const actor = game.actors.getName(name);
        const [item] = await actor.createEmbeddedDocuments('Item', [
          { name: 'Entrave d’essai', type: 'loot' },
        ]);
        // Avec un identifiant : le système refuse sinon un effet à un seul état.
        const end = {
          duration: { value: 0, units: 'rounds', expiry: 'turnEnd' },
          start: {
            time: game.time.worldTime,
            combat: game.combat.id,
            combatant: game.combat.combatant.id,
            round: game.combat.round,
            turn: game.combat.turn,
          },
        };
        const effect = {
          _id: foundry.utils.randomID(),
          name: 'Entravé',
          transfer: true,
          statuses: ['restrained'],
          ...(game.release.generation < 14 ? { flags: { [id]: end } } : end),
        };
        await item.createEmbeddedDocuments('ActiveEffect', [effect], { keepId: true });
      },
      [HERO, MODULE_ID] as const,
    );
    expect(await states(gm.page)).toEqual(['restrained', 'slowed']);
    await record(gm.page);
    await combat.endTurn(player.page);
    expect(ended(await taken(gm.page)).sort()).toEqual([
      ...(V14 ? [`state restrained suspended duration ${HERO}`] : []),
      `state slowed removed duration ${HERO}`,
    ]);
    expect(
      await gm.page.evaluate((name) => {
        const item = game.actors.getName(name).items.getName('Entrave d’essai');
        return item.effects.map((effect: any) => (effect.duration.expired ?? false) as boolean);
      }, HERO),
    ).toEqual([V14]);
    await gm.page.evaluate(
      (name) => game.actors.getName(name).items.getName('Entrave d’essai').delete(),
      HERO,
    );

    // Pendant le tour rapide du boss : son prochain tour est le lent, dans le même round.
    await combat.activate(gm.page, FOE, 0);
    await pose(gm.page, 'stunned', turns(1, 'turnEnd'), FOE);
    await pose(gm.page, 'immobilized', turns(2, 'turnEnd'), FOE);
    // Créé sans l'API : Foundry compterait les tours de tout le monde.
    if (V14) {
      await gm.page.evaluate(async (name) => {
        await game.actors.getName(name).createEmbeddedDocuments('ActiveEffect', [
          {
            name: 'Aveuglé',
            statuses: ['blind', 'disoriented'],
            duration: { value: 1, units: 'turns', expiry: 'turnStart' },
          },
        ]);
      }, HERO);
    }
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

test('en rounds, sur une étape dite ; porté par un personnage hors de la rencontre ; remis, l’état reste', async ({
  gm,
  player,
}) => {
  const combat = await seat(gm.page, player.page);
  await combat.start();
  // L'allié quitte la rencontre : ses états se comptent encore sur elle.
  await gm.page.evaluate(
    (name) => game.combat.combatants.find((other: any) => other.name === name).delete(),
    ALLY,
  );
  await combat.activate(gm.page, FOE);
  await pose(gm.page, 'slowed', turns(1, 'turnStart'), FOE, ALLY);
  await pose(gm.page, 'immobilized', { value: 1, units: 'rounds', expiry: 'roundStart' });
  await pose(gm.page, 'stunned', { value: 1, units: 'rounds', expiry: 'roundEnd' });
  await pose(gm.page, 'blind', { value: 1, units: 'rounds', expiry: 'turnEnd' }, FOE);
  // Des tours sans événement : ils finissent avec eux.
  await pose(gm.page, 'disoriented', { value: 1, units: 'turns' }, FOE);
  const undo = gm.page.evaluate(
    (id) =>
      new Promise<any>((resolve) => {
        const hook = Hooks.on(`${id}.stateChange`, (change: any) => {
          if (change.status !== 'immobilized') return;
          Hooks.off(`${id}.stateChange`, hook);
          resolve(change.undo);
        });
      }),
    MODULE_ID,
  );
  await combat.activate(player.page, HERO);
  expect(await states(gm.page)).toEqual(['blind', 'disoriented', 'immobilized', 'stunned']);
  await combat.nextRound();
  expect(await states(gm.page)).toEqual(['blind', 'disoriented', 'stunned']);
  await gm.page.evaluate(([id, undo]) => game.modules.get(id).api.states.restore(undo), [
    MODULE_ID,
    await undo,
  ] as const);
  expect(await states(gm.page, ALLY)).toEqual(['slowed']);
  await combat.activate(gm.page, FOE);
  expect(await states(gm.page, ALLY)).toEqual([]);
  await combat.activate(player.page, HERO);
  expect(await states(gm.page)).toEqual(['immobilized', 'stunned']);
  await combat.nextRound();
  expect(await states(gm.page)).toEqual(['immobilized']);
  await combat.nextRound();
  await combat.end();
  expect(await states(player.page)).toEqual(['immobilized']);
});

/** « N rounds » : la même phase du round dit (règle du livre). Le personnage et l'adversaire sont lents au départ. */
async function throughPhases(gm: Page, player: Page, between: boolean) {
  const rounds = (value: number) => ({ value, units: 'rounds' });
  const combat = await seat(gm, player);
  const speed = async (name: string, wanted: 'fast' | 'slow') => {
    await gm.evaluate(
      async ({ name, wanted }) => {
        const combatant = game.combat.combatants.find((other: any) => other.name === name);
        if (combatant.turnSpeed !== wanted) await combatant.toggleTurnSpeed();
      },
      { name, wanted },
    );
    await combat.wait();
  };
  await combat.start();
  await speed(HERO, 'slow');
  await speed(FOE, 'slow');
  if (between) await pose(gm, 'blind', rounds(1));
  await combat.activate(player, HERO);
  await pose(player, 'stunned', rounds(1));
  await combat.activate(gm, FOE);
  await pose(gm, 'slowed', rounds(1));
  await pose(gm, 'immobilized', rounds(2));
  // Redit dans une phase plus tardive : une autre fin, plus tard.
  await pose(gm, 'stunned', rounds(1));
  expect(await states(gm)).toEqual([
    ...(between ? ['blind'] : []),
    'immobilized',
    'slowed',
    'stunned',
  ]);

  await combat.nextRound();
  expect(await states(gm)).toEqual(['immobilized', 'slowed', 'stunned']);
  // Le personnage joue vite : ce tour vient avant la phase des PNJ lents, tout dure encore.
  await speed(HERO, 'fast');
  await combat.activate(player, HERO);
  expect(await states(gm)).toEqual(['immobilized', 'slowed', 'stunned']);
  await combat.activate(gm, FOE);
  expect(await states(player)).toEqual(['immobilized']);

  // Personne ne joue dans la phase attendue, ni après : l'état finit avec ce round.
  await combat.nextRound();
  await combat.activate(player, HERO);
  expect(await states(gm)).toEqual(['immobilized']);
  await combat.nextRound();
  expect(await states(player)).toEqual([]);
  await combat.end();
}

test('système seul : « N rounds » finissent à la même phase', async ({ gm, player }) => {
  await throughPhases(gm.page, player.page, false);
});

test(
  'Advanced Encounters : « N rounds » finissent à la même phase',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await throughPhases(gm.page, player.page, true);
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

interface Typed {
  value?: string;
  units?: string;
  expiry?: string;
}

/** Pose l'état d'un clic, puis saisit sa durée dans la fenêtre d'effet de Foundry ; `posed` : il l'est déjà. */
async function type(page: Page, status: string, typed: Typed, posed = false) {
  const id = await page.evaluate(
    async ({ name, status, posed }) => {
      const actor = game.actors.getName(name);
      if (!posed) await actor.toggleStatusEffect(status, { active: true });
      const effect = actor.effects.find((effect: any) => effect.statuses.has(status));
      // La fenêtre de Foundry, pas celle qu'un système pourrait lui préférer.
      await effect.sheet.render(true);
      return effect.sheet.id as string;
    },
    { name: HERO, status, posed },
  );
  const sheet = page.locator(`[id="${id}"]`);
  await sheet.locator('[data-action="tab"][data-tab="duration"]').click();
  if (typed.value) await sheet.locator('[name="duration.value"]').fill(typed.value);
  if (typed.units) await sheet.locator('[name="duration.units"]').selectOption(typed.units);
  if (typed.expiry) await sheet.locator('[name="duration.expiry"]').selectOption(typed.expiry);
  await sheet.locator('button[type="submit"]').click();
  await expect(sheet).toHaveCount(0);
}

/** Des durées saisies dans la fenêtre de Foundry : à chaque étape, les états qui finissent. */
async function typedDurations(gm: Page, player: Page) {
  const combat = await seat(gm, player);
  const over: Record<string, string[]> = {};
  const step = async (name: string, gesture: Promise<void>) => {
    await gesture;
    over[name] = ended(await taken(gm))
      .filter((line) => line.includes(' removed duration '))
      .map((line) => line.split(' ')[1]!)
      .sort();
  };
  await combat.start();
  // L'adversaire joue ; il n'est pas le premier de la liste. Les tours comptés sont les siens, comme la fenêtre le dit.
  await combat.activate(gm, FOE);
  await type(gm, 'slowed', { expiry: 'turnEnd' });
  await type(gm, 'stunned', { value: '1', units: 'turns', expiry: 'turnEnd' });
  await type(gm, 'immobilized', { value: '1', units: 'turns', expiry: 'turnStart' });
  await type(gm, 'restrained', { value: '1', units: 'rounds', expiry: 'turnEnd' });
  await type(gm, 'disoriented', { value: '1', units: 'rounds' });
  await type(gm, 'blind', { expiry: 'roundEnd' });
  await type(gm, 'flying', { value: '1', units: 'rounds', expiry: 'roundStart' });
  await type(gm, 'determined', { expiry: 'combatEnd' });
  // Sans événement : ses deux prochains tours. Il ne jouera pas au round 3 : finit avec ce round.
  await type(gm, 'prone', { value: '2', units: 'turns' });
  // Posé maintenant ; sa durée viendra plus tard.
  await gm.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('focused', { active: true }),
    HERO,
  );
  await settled(gm, player);
  await record(gm);

  await step('1 joueur', combat.activate(player, HERO));
  await step('1 allié', combat.activate(gm, ALLY));
  await step('round 2', combat.nextRound());
  await step('2 joueur', combat.activate(player, HERO));
  // Saisie par le joueur pendant son tour, sur un état posé au round d'avant : comptée d'ici.
  await type(player, 'focused', { value: '1', units: 'turns', expiry: 'turnEnd' }, true);
  await type(player, 'hidden', { value: '2', units: 'rounds' });
  await step('2 adversaire', combat.activate(gm, FOE));
  await step('2 allié', combat.activate(gm, ALLY));
  await step('round 3', combat.nextRound());
  await step('3 joueur', combat.activate(player, HERO));
  await step('3 allié', combat.activate(gm, ALLY));
  await step('round 4', combat.nextRound());
  await step('fin', combat.end());
  expect(over).toEqual({
    '1 joueur': ['slowed'],
    '1 allié': [],
    'round 2': ['blind', 'flying'],
    '2 joueur': [],
    // « 1 round », saisi pendant le tour lent d'un PNJ : le début de cette phase.
    '2 adversaire': ['disoriented', 'immobilized'],
    '2 allié': ['restrained', 'stunned'],
    'round 3': [],
    '3 joueur': [],
    '3 allié': ['focused'],
    'round 4': ['prone'],
    fin: ['determined', 'hidden'],
  });
}

test('système seul : une durée saisie dans la fenêtre de Foundry finit au bon moment', async ({
  gm,
  player,
}) => {
  test.skip(!V14, 'durées comptées : Foundry 14');
  await typedDurations(gm.page, player.page);
});

test(
  'Advanced Encounters : une durée saisie dans la fenêtre de Foundry finit au bon moment',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    test.skip(!V14, 'durées comptées : Foundry 14');
    await typedDurations(gm.page, player.page);
  },
);

test(
  'Advanced Encounters : durées saisies, tours rapides et lents',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    test.skip(!V14, 'durées comptées : Foundry 14');
    await gm.page.evaluate(
      (name) => game.actors.getName(name).update({ 'system.role': 'boss' }),
      FOE,
    );
    const combat = await seat(gm.page, player.page);
    await expect(gm.page.locator('#combat li.combatant').filter({ hasText: FOE })).toHaveCount(2);
    const speed = async (wanted: 'fast' | 'slow') => {
      await gm.page.evaluate(
        async ({ name, wanted }) => {
          const combatant = game.combat.combatants.find((other: any) => other.name === name);
          if (combatant.turnSpeed !== wanted) await combatant.toggleTurnSpeed();
        },
        { name: HERO, wanted },
      );
      await combat.wait();
    };
    await combat.start();
    await speed('fast');

    // Le joueur, pendant son tour rapide : son prochain tour sera lent, après ceux du boss.
    await combat.activate(player.page, HERO);
    await type(player.page, 'slowed', { value: '1', units: 'turns', expiry: 'turnEnd' });
    await type(player.page, 'immobilized', { value: '1', units: 'rounds', expiry: 'turnStart' });
    // Pendant le tour rapide du boss : son prochain est le lent, puis le rapide du round suivant.
    await combat.activate(gm.page, FOE, 0);
    await type(gm.page, 'stunned', { value: '1', units: 'turns', expiry: 'turnEnd' });
    await type(gm.page, 'restrained', { value: '2', units: 'turns', expiry: 'turnEnd' });
    await combat.activate(gm.page, FOE, 1);
    expect(await states(gm.page)).toEqual(['immobilized', 'restrained', 'slowed', 'stunned']);
    await combat.activate(gm.page, ALLY);
    expect(await states(gm.page)).toEqual(['immobilized', 'restrained', 'slowed']);

    await combat.nextRound();
    await speed('slow');
    await combat.activate(gm.page, FOE, 0);
    expect(await states(gm.page)).toEqual(['immobilized', 'restrained', 'slowed']);
    await combat.activate(gm.page, FOE, 1);
    expect(await states(gm.page)).toEqual(['immobilized', 'slowed']);
    await combat.activate(player.page, HERO);
    expect(await states(gm.page)).toEqual(['slowed']);
    await combat.endTurn(player.page);
    expect(await states(gm.page)).toEqual([]);
    await combat.end();
  },
);
