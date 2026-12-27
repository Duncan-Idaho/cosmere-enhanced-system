// Repos, santé à 0, blessure et retour à la vie : par les gestes du joueur et du MJ, en auto et en manuel. Le module ne
// crée aucune carte de chat à lui : une blessure produit celles du système et de Foundry.
import type { Page } from '@playwright/test';
import { FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

const HOOKS = ['rule', 'stateChange'] as const;

/** Relève les annonces de règle et d'état de cette page. */
const listen = (page: Page) =>
  page.evaluate(
    ({ id, hooks }) => {
      const g = globalThis as any;
      g.__heard = { rule: [], stateChange: [] };
      g.__hooks = hooks.map((name) => [
        `${id}.${name}`,
        Hooks.on(`${id}.${name}`, (event: any) => g.__heard[name].push(event)),
      ]);
    },
    { id: MODULE_ID, hooks: HOOKS },
  );

test.beforeEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) await listen(page);
});

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) {
    await page.evaluate(() => {
      const g = globalThis as any;
      for (const [name, hook] of g.__hooks ?? []) Hooks.off(name, hook);
      delete g.__hooks;
    });
  }
});

/** Les annonces de règle depuis le dernier appel, en court. */
const rules = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (globalThis as any).__heard.rule
      .splice(0)
      .map(
        ({ rule, phase, changes, label }: any) =>
          `${phase} ${rule} ${changes.map((c: any) => `${c.change} ${c.status}`).join(', ')}` +
          (label.includes('CES.') ? ` ${label}` : ''),
      ),
  );

/** Les annonces d'état depuis le dernier appel, avec leur raison. */
const changes = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (globalThis as any).__heard.stateChange
      .splice(0)
      .map(({ change, status, reason }: any) => `${change} ${status} ${reason.rule}`),
  );

const automate = (gm: Page, mode: 'manual' | 'auto') =>
  gm.evaluate(({ id, mode }) => game.settings.set(id, 'automation', { default: mode, rules: {} }), {
    id: MODULE_ID,
    mode,
  });

const choose = (gm: Page, key: string, value: string) =>
  gm.evaluate(({ id, key, value }) => game.settings.set(id, key, value), {
    id: MODULE_ID,
    key,
    value,
  });

/** Les états du personnage, avec leur niveau : `exhausted 2`. */
const states = (page: Page, name: string = WORLD.character): Promise<string[]> =>
  page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.states.list(game.actors.getName(name))
        .filter((state: any) => state.active)
        .map((state: any) => `${state.status} ${state.level}`),
    { id: MODULE_ID, name },
  );

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);

const tire = (gm: Page) =>
  gm.evaluate(async ({ id, character }) => {
    const { states } = game.modules.get(id).api;
    const actor = game.actors.getName(character);
    await states.apply(actor, 'exhausted', { levels: 2 });
    await states.apply(actor, 'empowered');
  }, names);

async function openSheet(page: Page) {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, WORLD.character);
  const sheet = page.locator(`[id="${id}"]`);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Le repos long, par le bouton de la fiche puis son dialogue. */
async function longRest(page: Page, answer: 'continue' | 'cancel'): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('[data-action="long-rest"]').click();
  const dialog = page.locator('.application.dialog-v2, dialog.application').last();
  await dialog.locator(`[data-action="${answer}"]`).click();
  await expect(dialog).toHaveCount(0);
  await sheet.locator('[data-action="close"]').click();
}

for (const who of ['gm', 'player'] as const) {
  test(`repos long en auto (${who}) : un niveau d’Exhausted et Empowered, une seule fois`, async ({
    gm,
    player,
  }) => {
    const { page } = { gm, player }[who];
    const pages = [gm.page, player.page];
    await automate(gm.page, 'auto');
    await tire(gm.page);
    await settled(...pages);
    for (const each of pages) await changes(each);

    await longRest(page, 'cancel');
    await settled(...pages);
    expect(await states(gm.page)).toEqual(['empowered 1', 'exhausted 2']);

    await longRest(page, 'continue');
    await expect.poll(() => states(gm.page)).toEqual(['exhausted 1']);
    await settled(...pages);
    expect(await states(player.page)).toEqual(['exhausted 1']);
    for (const each of pages) {
      expect(await changes(each)).toEqual([
        'level exhausted exhausted.longRest',
        'removed empowered empowered.rest',
      ]);
    }
    // L'annonce de règle n'est faite que chez qui se repose, et porte de quoi remettre l'état.
    expect(await rules((page === gm.page ? player : gm).page)).toEqual([]);
    const undone = await page.evaluate(async (id) => {
      const heard = (globalThis as any).__heard.rule;
      const { states } = game.modules.get(id).api;
      const undo = heard.flatMap((event: any) => event.undo);
      for (const token of undo) await states.restore(token);
      return undo.length as number;
    }, MODULE_ID);
    expect(undone).toBe(2);
    expect(await rules(page)).toEqual([
      'done exhausted.longRest level exhausted',
      'done empowered.rest removed empowered',
    ]);
    expect(await states(gm.page)).toEqual(['empowered 1', 'exhausted 2']);
    expect(await messageCount(gm.page)).toBe(0);
  });
}

test('repos en manuel : rien ne change, la règle est annoncée puis jouée à la demande', async ({
  gm,
  player,
}) => {
  await tire(gm.page);
  await longRest(player.page, 'continue');
  await settled(player.page, gm.page);
  expect(await states(gm.page)).toEqual(['empowered 1', 'exhausted 2']);
  expect(await messageCount(gm.page)).toBe(0);

  const requests = await player.page.evaluate(() =>
    (globalThis as any).__heard.rule.map((event: any) => event.request),
  );
  expect(await rules(gm.page)).toEqual([]);
  expect(await rules(player.page)).toEqual(['due exhausted.longRest ', 'due empowered.rest ']);
  // Le clic d'une carte, chez le joueur.
  await player.page.evaluate(
    async ({ id, requests }) => {
      for (const request of requests) await game.modules.get(id).api.rules.run(request);
    },
    { id: MODULE_ID, requests },
  );
  await expect.poll(() => states(player.page)).toEqual(['exhausted 1']);
});

test('repos court : Empowered finit, sauf au choix « repos long » ; la fin dite par la durée est suivie', async ({
  gm,
  player,
}) => {
  const rest = () =>
    player.page.evaluate(
      (name) => game.actors.getName(name).shortRest({ dialog: false }),
      WORLD.character,
    );
  await automate(gm.page, 'auto');
  await tire(gm.page);
  await gm.page.evaluate(
    ({ id, character }) =>
      game.modules.get(id).api.states.apply(game.actors.getName(character), 'focused', {
        duration: { expiry: `${id}.rest` },
      }),
    names,
  );
  await choose(gm.page, 'empoweredRest', 'long');
  await settled(gm.page, player.page);
  await rest();
  await expect.poll(() => states(gm.page)).toEqual(['empowered 1', 'exhausted 2']);
  await settled(player.page, gm.page);
  expect(await states(gm.page)).toEqual(['empowered 1', 'exhausted 2']);

  await choose(gm.page, 'empoweredRest', 'rest');
  await settled(gm.page, player.page);
  await rest();
  await expect.poll(() => states(gm.page)).toEqual(['exhausted 2']);
});

/** Saisit la santé sur la fiche, puis la ferme. */
async function typeHealth(page: Page, value: number): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('.resource.hea .bar').click();
  const input = sheet.locator('.resource.hea input');
  await input.fill(String(value));
  await input.press('Tab');
  await expect
    .poll(() =>
      page.evaluate(
        (name) => game.actors.getName(name).system.resources.hea.value as number,
        WORLD.character,
      ),
    )
    .toBe(value);
  await sheet.locator('[data-action="close"]').click();
}

for (const who of ['gm', 'player'] as const) {
  test(`santé à 0 en auto (${who}) : Unconscious et Prone, puis Prone seul au retour`, async ({
    gm,
    player,
  }) => {
    const { page } = { gm, player }[who];
    await typeHealth(gm.page, 5);
    await automate(gm.page, 'auto');
    await settled(gm.page, player.page);

    await typeHealth(page, 0);
    await expect.poll(() => states(player.page)).toEqual(['prone 1', 'unconscious 1']);
    await typeHealth(page, 3);
    await expect.poll(() => states(player.page)).toEqual(['prone 1']);
    await settled(page, gm.page, player.page);
    expect(await rules(page)).toEqual([
      'done health.zero applied unconscious, applied prone',
      'done health.recover removed unconscious',
    ]);
    expect(await rules((page === gm.page ? player : gm).page)).toEqual([]);
    expect(await messageCount(gm.page)).toBe(0);
  });
}

test('santé à 0 : un jeton non lié tombe seul ; en manuel, la chute est seulement annoncée', async ({
  gm,
  player,
}) => {
  await typeHealth(gm.page, 5);
  await settled(gm.page, player.page);
  await typeHealth(player.page, 0);
  await settled(player.page, gm.page);
  expect(await rules(player.page)).toEqual(['due health.zero ']);
  expect(await states(gm.page)).toEqual([]);

  await automate(gm.page, 'auto');
  const seen = await gm.page.evaluate(async ({ id, adversary }) => {
    const base = game.actors.getName(adversary);
    const [token] = await game.scenes.active.createEmbeddedDocuments('Token', [
      { name: 'Jeton non lié', actorId: base.id, actorLink: false, x: 300, y: 300 },
    ]);
    // Un adversaire neuf n'a pas de santé : le maximum est saisi.
    await token.actor.update({
      'system.resources.hea.max': { override: 5, useOverride: true },
      'system.resources.hea.value': 5,
    });
    await token.actor.applyDamage([{ amount: 50, type: 'vital' }], { chatMessage: false });
    const { states } = game.modules.get(id).api;
    for (let i = 0; i < 100 && !states.has(token.actor, 'prone'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return [states.has(token.actor, 'unconscious'), states.has(base, 'unconscious')];
  }, names);
  expect(seen).toEqual([true, false]);
});

/** Chaque dé à N faces rend `ceil((1 - u) × N)`. */
const forceDice = (page: Page, u: number) =>
  page.evaluate((u) => {
    CONFIG.Dice.randomUniform = () => u;
  }, u);

/**
 * Un jet de blessure, puis la flèche de sa carte, depuis la page de `page`. `effect` force le dé de la table d'effets,
 * lancé au clic chez ce même client.
 */
async function injure(page: Page, u: number, effect = u): Promise<void> {
  await forceDice(page, u);
  await page.evaluate((name) => game.actors.getName(name).rollInjury(), WORLD.character);
  const id = await page.evaluate(async () => {
    while (!game.messages.contents.at(-1)?.flags['cosmere-rpg']?.injury) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return game.messages.contents.at(-1).id as string;
  });
  await page.evaluate(() => {
    ui.sidebar.changeTab('chat', 'primary');
    ui.sidebar.toggleExpanded(true);
  });
  await forceDice(page, effect);
  await page.locator(`#chat [data-message-id="${id}"] [data-action="apply"]`).click();
}

const injuries = (page: Page) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.filter((item: any) => item.type === 'injury')
        .map((item: any) => [
          item.system.type,
          item.system.duration.initial === item.system.duration.remaining,
          item.effects.map((effect: any) => [...effect.statuses].join()).join(),
        ]),
    WORLD.character,
  );

test('blessure en auto (joueur) : complétée, avec l’état tiré, qui part avec elle', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  // Qui clique tire l'effet : 3, Exhausted de deux niveaux.
  // 20 au jet de blessure : une plaie.
  await injure(player.page, 0.01, 0.65);
  await expect.poll(() => states(player.page)).toEqual(['exhausted 2']);
  expect(await injuries(player.page)).toEqual([['flesh_wound', true, 'exhausted']]);
  await settled(player.page, gm.page);
  expect(await rules(player.page)).toEqual(['done injury.state applied exhausted']);
  expect(await changes(player.page)).toEqual(['applied exhausted injury.state']);
  // Deux messages : la carte de blessure du système, et le tirage de sa table, visible comme elle.
  const messages = await player.page.evaluate((id) => {
    return game.messages.map((message: any) => [
      message.whisper.length,
      message.visible,
      !!message.flags[id],
    ]);
  }, MODULE_ID);
  expect(messages).toEqual([
    [0, true, false],
    [0, true, false],
  ]);

  // Comme avec le module d'origine, tout se fait chez qui a cliqué : la blessure complétée et le dé.
  expect(
    await player.page.evaluate((name) => {
      const injury = game.actors.getName(name).items.find((item: any) => item.type === 'injury');
      const roll = game.messages.contents.at(-1) as any;
      return [injury._stats.lastModifiedBy === game.user!.id, roll.author.id === game.user!.id];
    }, WORLD.character),
  ).toEqual([true, true]);

  // Le repos long ne touche pas l'état d'une blessure ; la retirer l'enlève.
  await longRest(player.page, 'continue');
  await settled(player.page, gm.page);
  expect(await states(gm.page)).toEqual(['exhausted 2']);
  await gm.page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.find((item: any) => item.type === 'injury')
        .delete(),
    WORLD.character,
  );
  await expect.poll(() => states(player.page)).toEqual([]);
});

test('blessure en manuel : celle du système telle quelle, puis complétée à la demande', async ({
  gm,
  player,
}) => {
  await injure(player.page, 0.01);
  await expect.poll(() => injuries(gm.page).then((list) => list.length)).toBe(1);
  await settled(player.page, gm.page);
  expect((await injuries(gm.page))[0]![2]).toBe('');
  expect(await messageCount(gm.page)).toBe(1);
  const request = await player.page.evaluate(() => (globalThis as any).__heard.rule[0].request);
  expect(await rules(player.page)).toEqual(['due injury.state ']);

  await forceDice(player.page, 0.65);
  const again = await player.page.evaluate(
    async ({ id, request }) => {
      const { rules } = game.modules.get(id).api;
      const first = await rules.run(request);
      return [first.phase, first.messages.length, await rules.run(request)];
    },
    { id: MODULE_ID, request },
  );
  // Une seconde fois, il n'y a plus rien à faire.
  expect(again).toEqual(['done', 1, null]);
  expect(await injuries(gm.page)).toEqual([['flesh_wound', true, 'exhausted']]);
});

test('blessure mortelle, puis retour à la vie : Dead s’en va, la blessure reste', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    // Trois blessures au compteur : −15 au jet.
    const wounds = [1, 2, 3].map((n) => ({ type: 'injury', name: `Ancienne ${n}` }));
    await actor.createEmbeddedDocuments('Item', wounds);
    const scene = game.scenes.active;
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(name);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: actor.id, defeated: true },
    ]);
  }, WORLD.character);
  await injure(gm.page, 0.99);
  await expect.poll(() => states(player.page)).toEqual(['dead 1']);

  const revived = await player.page.evaluate(async ({ id, character }) => {
    const { rules } = game.modules.get(id).api;
    const event = await rules.run({
      rule: 'life.return',
      actor: game.actors.getName(character).uuid,
      data: {},
    });
    return event.changes.map((change: any) => `${change.change} ${change.status}`);
  }, names);
  expect(revived).toEqual(['suspended dead']);
  await expect.poll(() => states(player.page)).toEqual([]);
  expect((await injuries(gm.page)).at(-1)).toEqual(['death', true, 'dead']);
  expect(
    await gm.page.evaluate(() => game.combats.contents[0].combatants.contents[0].defeated),
  ).toBe(false);
});

/** Au choix « début de combat » : une blessure Surprised, puis une rencontre jusqu'à la fin du tour ou du round. */
async function playSurprised(gm: Page, end: 'turn' | 'round'): Promise<void> {
  await automate(gm, 'auto');
  await choose(gm, 'injurySurprised', 'combat');
  await gm.evaluate(async (name) => {
    const effect = { name: 'Surprised', statuses: ['surprised'], disabled: true, transfer: true };
    const effects = [{ ...effect, _id: foundry.utils.randomID() }];
    await game.actors
      .getName(name)
      .createEmbeddedDocuments('Item', [{ type: 'injury', name: 'Blessure', effects }]);
  }, WORLD.character);
  expect(await states(gm)).toEqual([]);

  await gm.evaluate(async (name) => {
    const scene = game.scenes.active;
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(name);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combat.activate();
    await combat.startCombat();
  }, WORLD.character);
  await expect.poll(() => states(gm)).toEqual(['surprised 1']);

  await gm.evaluate(async (end) => {
    const { combat } = game;
    if (end === 'round') return void (await combat.nextRound());
    await combat.setCurrentTurnFromCombatant(combat.turns[0]);
    await combat.nextTurn();
  }, end);
  await expect.poll(() => states(gm)).toEqual([]);
  expect(await changes(gm)).toEqual(
    expect.arrayContaining(['resumed surprised injury.state', 'suspended surprised injury.state']),
  );

  // Le choix inverse rend l'état à la blessure.
  await choose(gm, 'injurySurprised', 'injury');
  await expect.poll(() => states(gm)).toEqual(['surprised 1']);
}

test('Surprised d’une blessure au début du combat, levé à la fin du premier round', async ({
  gm,
}) => {
  await playSurprised(gm.page, 'round');
});

test('Surprised d’une blessure, système seul : un tour pris par un autre ne le lève pas', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await choose(gm.page, 'injurySurprised', 'combat');
  await gm.page.evaluate(async (name) => {
    const effect = { name: 'Surprised', statuses: ['surprised'], disabled: true, transfer: true };
    const effects = [{ ...effect, _id: foundry.utils.randomID() }];
    await game.actors
      .getName(name)
      .createEmbeddedDocuments('Item', [{ type: 'injury', name: 'Blessure', effects }]);
  }, WORLD.character);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await expect.poll(() => states(gm.page)).toEqual(['surprised 1']);

  await combat.activate(player.page, HERO);
  await combat.activate(gm.page, FOE);
  expect(await states(gm.page)).toEqual(['surprised 1']);

  await combat.nextRound();
  await expect.poll(() => states(gm.page)).toEqual([]);
});

test(
  'Surprised d’une blessure avec Advanced Encounters : levé à la fin du tour',
  { tag: '@encounters' },
  async ({ gm, knownErrors }) => {
    // Défaut connu d'Advanced Encounters : il prend le parent d'un effet, ici une blessure, pour un personnage.
    knownErrors.push('getActiveTokens is not a function');
    await playSurprised(gm.page, 'turn');
  },
);

test(
  'Surprised d’une blessure et d’un talent : la blessure cède à la fin du tour, le talent dure',
  { tag: '@encounters' },
  async ({ gm, player, knownErrors }) => {
    knownErrors.push('getActiveTokens is not a function');
    const { page } = gm;
    await automate(page, 'auto');
    await choose(page, 'injurySurprised', 'combat');
    await page.evaluate(async (name) => {
      const effect = { name: 'Surprised', statuses: ['surprised'], disabled: true, transfer: true };
      const effects = [{ ...effect, _id: foundry.utils.randomID() }];
      await game.actors
        .getName(name)
        .createEmbeddedDocuments('Item', [{ type: 'injury', name: 'Blessure', effects }]);
    }, HERO);
    const combat = await seat(page, player.page);
    await combat.start();
    await combat.activate(page, FOE);
    // Comme un talent de l'adversaire : jusqu'au début de son prochain tour.
    await page.evaluate(
      async ({ id, hero, foe }) => {
        const { id: combatant } = game.combat.combatants.find((other: any) => other.name === foe);
        await game.modules.get(id).api.states.apply(game.actors.getName(hero), 'surprised', {
          duration: { expiry: 'turnStart' },
          start: { combatant },
        });
      },
      { id: MODULE_ID, hero: HERO, foe: FOE },
    );
    /** Le Surprised de la blessure agit-il, et celui du talent ? */
    const sources = () =>
      page.evaluate((name) => {
        const active = [...game.actors.getName(name).allApplicableEffects()].filter(
          (effect: any) => effect.active && effect.statuses.has('surprised'),
        );
        return active.map((effect: any) => effect.parent.documentName as string).sort();
      }, HERO);
    await expect.poll(sources).toEqual(['Actor', 'Item']);
    await combat.activate(player.page, HERO);
    await combat.endTurn(player.page);
    expect(await sources()).toEqual(['Actor']);
    await combat.nextRound();
    await combat.activate(page, FOE);
    expect(await sources()).toEqual([]);
  },
);

test(
  'Surprised d’une blessure avec Advanced Encounters : l’action du premier tour est perdue, pas celle du suivant',
  { tag: '@encounters' },
  async ({ gm, knownErrors }) => {
    knownErrors.push('getActiveTokens is not a function');
    const { page } = gm;
    await automate(page, 'auto');
    await choose(page, 'injurySurprised', 'combat');
    await page.evaluate(async (name) => {
      const effect = { name: 'Surprised', statuses: ['surprised'], disabled: true, transfer: true };
      const effects = [{ ...effect, _id: foundry.utils.randomID() }];
      await game.actors
        .getName(name)
        .createEmbeddedDocuments('Item', [{ type: 'injury', name: 'Blessure', effects }]);
      const scene = game.scenes.active;
      const combat = await (globalThis as any).Combat.create({ scene: scene.id });
      const token = scene.tokens.getName(name);
      await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
      ]);
      await combat.activate();
    }, WORLD.character);
    // Dès l'entrée dans la rencontre, avant son lancement : Advanced Encounters compte les actions au lancement.
    await expect.poll(() => states(page)).toEqual(['surprised 1']);

    /** Les actions du tour en cours chez Advanced Encounters : celles de base, et ce que Surprised en a pris. */
    const actions = () =>
      page.evaluate(() => {
        const { combatant } = game.combat;
        const [base] = combatant.actionsAvailableGroups;
        const name = game.i18n.localize('COSMERE.Status.Surprised');
        const taken = (used: any[]) =>
          used.filter((entry) => entry.name === name).reduce((sum, entry) => sum + entry.cost, 0);
        return {
          speed: combatant.turnSpeed as string,
          max: base.max as number,
          actions: taken(combatant.actionsUsed),
          reactions: taken(combatant.reactionsUsed),
        };
      });
    const takeTurn = async () => {
      await page.evaluate(async () => {
        const { combat } = game;
        await combat.setCurrentTurnFromCombatant(combat.turns[0]);
      });
      await settled(page);
      await page.evaluate((id) => game.modules.get(id).api.turns.settled(), MODULE_ID);
      await settled(page);
    };

    await page.evaluate(() => game.combat.startCombat());
    await expect.poll(() => page.evaluate(() => game.combat.round)).toBe(1);
    await takeTurn();
    expect(await states(page)).toEqual(['surprised 1']);
    expect(await actions()).toEqual({ speed: 'slow', max: 3, actions: 1, reactions: 1 });

    // Fin du tour : la blessure se repose ; au round suivant, toutes les actions.
    await page.evaluate(() => game.combat.nextTurn());
    await expect.poll(() => states(page)).toEqual([]);
    await page.evaluate(() => game.combat.nextRound());
    await expect.poll(() => page.evaluate(() => game.combat.round)).toBe(2);
    await takeTurn();
    expect((await actions()).actions).toBe(0);
  },
);
