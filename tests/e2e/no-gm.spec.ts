// Sans MJ connecté : le MJ quitte vraiment le monde, et le joueur joue les règles d'état de son personnage. Un second
// joueur, qui possède aussi le personnage, regarde : il ne doit rien écrire. Les objets sont fictifs ; seuls leurs
// identifiants sont ceux du système.
import type { Browser, Page } from '@playwright/test';
import { expect, moduleErrors, test } from './fixtures';
import { seat } from './combat';
import { settled } from './foundry';
import { attendrePret, connecter, quitter, type SessionBanc } from './kit/foundry.mjs';
import { begin, BEFORE, button, later, points, tab, windowOf } from './upkeep';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

const activeGM = (page: Page) => page.evaluate(() => (game.users.activeGM?.name as string) ?? null);

/** Le MJ part, le second joueur arrive ; à la fin, le MJ revient, pour la remise à zéro. */
async function withoutGM(
  { browser, gm, player }: { browser: Browser; gm: SessionBanc; player: SessionBanc },
  play: (second: Page) => Promise<void>,
): Promise<void> {
  await gm.page.evaluate(async ({ character, second }) => {
    const user = game.users.getName(second);
    await game.actors
      .getName(character)
      .update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
  }, names);
  await settled(gm.page, player.page);
  let second: SessionBanc | undefined;
  try {
    second = await connecter(browser, process.env.FOUNDRY_BANCS_INSTANCE!, WORLD.second, {
      canvas: true,
    });
    await second.page.waitForFunction(() => canvas.ready === true);
    await gm.page.goto('about:blank');
    for (const page of [player.page, second.page]) {
      await expect.poll(() => activeGM(page)).toBeNull();
      await listen(page);
    }
    await play(second.page);
    expect(moduleErrors(second.erreurs)).toEqual([]);
  } finally {
    await quitter(second);
    await gm.page.goto(new URL('/game', process.env.FOUNDRY_BANCS_INSTANCE!).href);
    await attendrePret(gm.page);
    await gm.page.waitForFunction(() => canvas.ready === true);
    await expect.poll(() => activeGM(player.page)).toBe(WORLD.gm);
    await unlisten(player.page);
  }
}

/** Relève les changements d'état vus dans cette page (une seconde écriture y serait) et ses annonces de règle. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__changes = [];
    g.__rules = [];
    const state = Hooks.on(`${id}.stateChange`, (change: any) =>
      g.__changes.push(
        `${change.change} ${change.status} ${change.reason.rule} ${game.users.get(change.user).name}`,
      ),
    );
    const rule = Hooks.on(`${id}.rule`, (event: any) =>
      g.__rules.push(`${event.phase} ${event.rule}`),
    );
    g.__noGM = [
      ['stateChange', state],
      ['rule', rule],
    ];
  }, MODULE_ID);

const unlisten = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    for (const [name, hook] of g.__noGM ?? []) Hooks.off(`${id}.${name}`, hook);
    delete g.__noGM;
  }, MODULE_ID);

const changes = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as any).__changes.splice(0));

const rules = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as any).__rules.splice(0));

const read = (page: Page, name: string = WORLD.character) =>
  page.evaluate(
    ({ id, name }) => {
      const { api } = game.modules.get(id);
      const actor = game.actors.getName(name);
      const states = api.states.list(actor).filter((state: any) => state.active);
      return {
        states: states.map((state: any) => state.status as string).sort(),
        stance: api.stance(actor) as string | null,
      };
    },
    { id: MODULE_ID, name },
  );

const automate = (gm: Page) =>
  gm.evaluate(
    (id) => game.settings.set(id, 'automation', { default: 'auto', rules: {} }),
    MODULE_ID,
  );

/** Le joueur utilise une action depuis sa fiche, à la souris, puis la ferme. */
async function use(page: Page, uuid: string) {
  const sheetId = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, WORLD.character);
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
  await settled(page);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), WORLD.character);
}

/** Le joueur fait glisser son jeton d'une case. */
async function step(page: Page) {
  const position = () =>
    page.evaluate((name) => canvas.scene.tokens.getName(name).y as number, WORLD.character);
  const before = await position();
  const { x, y, cell } = await page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((token: any) => token.name === name);
    const point = canvas.clientCoordinatesFromCanvas(token.center);
    return { x: point.x, y: point.y, cell: canvas.grid.size * canvas.stage.scale.y };
  }, WORLD.character);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + cell, { steps: 10 });
  await page.mouse.up();
  await expect.poll(position).not.toBe(before);
}

test('sans MJ, le joueur pose Braced, le perd à l’attaque et au déplacement, et prend une posture', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  const items = await gm.page.evaluate(async (name) => {
    // Un joueur ne déplace pas son jeton dans un jeu en pause.
    game.togglePause(false, { broadcast: true });
    const actor = game.actors.getName(name);
    const [brace] = await actor.createEmbeddedDocuments('Item', [
      { name: 'Brace', type: 'action', system: { id: 'brace' } },
    ]);
    const [strike] = await actor.createEmbeddedDocuments('Item', [
      {
        name: 'Frappe d’essai',
        type: 'action',
        system: { id: 'frappe-essai', damage: { formula: '1d6', type: 'keen' } },
      },
    ]);
    const [talent] = await actor.createEmbeddedDocuments('Item', [
      {
        name: 'Posture d’essai',
        type: 'talent',
        system: { id: 'flamestance', modality: 'stance' },
      },
    ]);
    const [stance] = await talent.createEmbeddedDocuments('Item', [
      { name: 'Prendre la posture d’essai', type: 'action', system: { id: 'flamestance' } },
    ]);
    return {
      brace: brace.uuid as string,
      strike: strike.uuid as string,
      stance: stance.uuid as string,
    };
  }, WORLD.character);

  await withoutGM({ browser, gm, player }, async (second) => {
    const pages = [player.page, second];
    const expectStates = async (states: string[], seen: string) => {
      await expect.poll(async () => (await read(second)).states).toEqual(states);
      await settled(...pages);
      // Une seule écriture, par qui a fait le geste.
      for (const page of pages) expect(await changes(page)).toEqual([seen]);
    };
    for (const gesture of [() => use(player.page, items.strike), () => step(player.page)]) {
      await use(player.page, items.brace);
      await expectStates(['braced'], `applied braced action.use ${WORLD.player}`);
      await gesture();
      await expectStates([], `removed braced braced.end ${WORLD.player}`);
    }
    await use(player.page, items.stance);
    await expect.poll(async () => (await read(second)).stance).toBe('flamestance');
    await settled(...pages);
    // L'annonce n'est faite que chez qui joue la règle.
    expect(await rules(player.page)).toEqual([
      'done action.use',
      'done braced.end',
      'done action.use',
      'done braced.end',
      'done action.use',
    ]);
    expect(await rules(second)).toEqual([]);
  });
});

test('sans MJ, en manuel : la règle est annoncée chez le joueur, qui la déclenche', async ({
  browser,
  gm,
  player,
}) => {
  const uuid = await gm.page.evaluate(async (name) => {
    const [brace] = await game.actors
      .getName(name)
      .createEmbeddedDocuments('Item', [
        { name: 'Brace', type: 'action', system: { id: 'brace' } },
      ]);
    return brace.uuid as string;
  }, WORLD.character);
  await withoutGM({ browser, gm, player }, async (second) => {
    await player.page.evaluate((id) => {
      const g = globalThis as any;
      Hooks.once(`${id}.rule`, (event: any) => (g.__request = event.request));
    }, MODULE_ID);
    await use(player.page, uuid);
    await settled(player.page, second);
    expect(await rules(player.page)).toEqual(['due action.use']);
    expect(await rules(second)).toEqual([]);
    expect((await read(second)).states).toEqual([]);
    // Le bouton d'une carte.
    await player.page.evaluate(
      (id) => game.modules.get(id).api.rules.run((globalThis as any).__request),
      MODULE_ID,
    );
    await expect.poll(async () => (await read(second)).states).toEqual(['braced']);
  });
});

/** Le repos long, par le bouton de la fiche puis son dialogue. */
async function longRest(page: Page) {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, WORLD.character);
  await page.locator(`[id="${id}"] [data-action="long-rest"]`).click();
  const dialog = page.locator('.application.dialog-v2, dialog.application').last();
  await dialog.locator('[data-action="continue"]').click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), WORLD.character);
}

test('sans MJ, repos long et santé à 0 du personnage du joueur : une seule écriture', async ({
  browser,
  gm,
  player,
}) => {
  const setHealth = (page: Page, value: number) =>
    page.evaluate(
      ({ character, value }) =>
        game.actors.getName(character).update({ 'system.resources.hea.value': value }),
      { ...WORLD, value },
    );
  await setHealth(gm.page, 5);
  await automate(gm.page);
  await gm.page.evaluate(async ({ id, character }) => {
    const { states } = game.modules.get(id).api;
    const actor = game.actors.getName(character);
    await states.apply(actor, 'exhausted', { levels: 2 });
    await states.apply(actor, 'empowered');
    await states.apply(actor, 'focused', { duration: { expiry: `${id}.rest` } });
  }, names);

  await withoutGM({ browser, gm, player }, async (second) => {
    const pages = [player.page, second];
    const by = (list: string[]) => list.map((line) => `${line} ${WORLD.player}`);

    await longRest(player.page);
    await expect.poll(async () => (await read(second)).states).toEqual(['exhausted']);
    await settled(...pages);
    for (const page of pages) {
      const seen = await changes(page);
      expect(seen.slice(0, 2)).toEqual(
        by(['level exhausted exhausted.longRest', 'removed empowered empowered.rest']),
      );
      // La fin de Focused : supprimé en V13, expiré en V14.
      expect(seen).toHaveLength(3);
      expect(seen[2]).toContain('focused duration');
    }

    await setHealth(player.page, 0);
    await expect
      .poll(async () => (await read(second)).states)
      .toEqual(['exhausted', 'prone', 'unconscious']);
    await settled(...pages);
    await setHealth(player.page, 3);
    await expect.poll(async () => (await read(second)).states).toEqual(['exhausted', 'prone']);
    await settled(...pages);
    for (const page of pages) {
      expect(await changes(page)).toEqual(
        by([
          'applied unconscious health.zero',
          'applied prone health.zero',
          'removed unconscious health.recover',
        ]),
      );
    }
    expect(await rules(player.page)).toEqual([
      'done exhausted.longRest',
      'done empowered.rest',
      'done health.zero',
      'done health.recover',
    ]);
    expect(await rules(second)).toEqual([]);
  });
});

test('sans MJ, le joueur ramène son personnage à la vie, blessure mortelle et rencontre comprises', async ({
  browser,
  gm,
  player,
}) => {
  await gm.page.evaluate(async ({ id, character }) => {
    const actor = game.actors.getName(character);
    const [injury] = await actor.createEmbeddedDocuments('Item', [
      { type: 'injury', name: 'Blessure mortelle' },
    ]);
    await injury.createEmbeddedDocuments(
      'ActiveEffect',
      [
        // Le système exige un identifiant d'un effet à un seul état.
        { _id: foundry.utils.randomID(), name: 'Mort', statuses: ['dead'], transfer: true },
      ],
      { keepId: true },
    );
    await game.modules.get(id).api.states.apply(actor, 'dead');
    const scene = game.scenes.active;
    const combat = await Combat.create({ scene: scene.id });
    await combat.createEmbeddedDocuments('Combatant', [
      {
        tokenId: scene.tokens.getName(character).id,
        sceneId: scene.id,
        actorId: actor.id,
        defeated: true,
      },
    ]);
  }, names);

  await withoutGM({ browser, gm, player }, async (second) => {
    expect((await read(second)).states).toEqual(['dead']);
    // Le clic d'une carte, chez les deux joueurs : la seconde fois, plus rien à faire.
    const run = (page: Page) =>
      page.evaluate(
        async ({ id, character }) =>
          (
            await game.modules.get(id).api.rules.run({
              rule: 'life.return',
              actor: game.actors.getName(character).uuid,
              data: {},
            })
          )?.phase ?? null,
        names,
      );
    expect(await run(player.page)).toBe('done');
    await expect.poll(async () => (await read(second)).states).toEqual([]);
    expect(await run(second)).toBeNull();
    expect(
      await second.evaluate(() => game.combats.contents[0].combatants.contents[0].defeated),
    ).toBe(false);
  });
});

test('sans MJ, une action agit sur les personnages du joueur, et laisse les autres cibles', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  const uuid = await gm.page.evaluate(async ({ id, character }) => {
    const [item] = await game.actors
      .getName(character)
      .createEmbeddedDocuments('Item', [
        { name: 'Cri d’essai', type: 'action', system: { id: 'cri-essai' } },
      ]);
    await item.createEmbeddedDocuments(
      'ActiveEffect',
      [
        {
          _id: foundry.utils.randomID(),
          name: 'Ralenti',
          statuses: ['slowed'],
          transfer: false,
          flags: { [id]: { apply: { target: 'targets', on: 'use' } } },
        },
      ],
      { keepId: true },
    );
    return item.uuid as string;
  }, names);

  await withoutGM({ browser, gm, player }, async (second) => {
    await player.page.evaluate(({ ally, adversary }) => {
      for (const name of [adversary, ally]) {
        canvas.tokens.placeables
          .find((token: any) => token.name === name)
          .setTarget(true, { releaseOthers: false });
      }
    }, names);
    await use(player.page, uuid);
    await expect.poll(async () => (await read(second, WORLD.ally)).states).toEqual(['slowed']);
    await settled(player.page, second);
    expect((await read(second, WORLD.adversary)).states).toEqual([]);

    // La règle d'un personnage qui n'est pas au joueur : rien, et pas d'erreur.
    expect(
      await player.page.evaluate(
        ({ id, adversary }) =>
          game.modules.get(id).api.rules.run({
            rule: 'life.return',
            actor: game.actors.getName(adversary).uuid,
            data: {},
          }),
        names,
      ),
    ).toBeNull();
  });
});

test('sans MJ, le joueur pose un état à valeur par la fenêtre que l’API ouvre', async ({
  browser,
  gm,
  player,
}) => {
  await withoutGM({ browser, gm, player }, async (second) => {
    const { page } = player;
    await page.evaluate(({ id, character }) => {
      (globalThis as any).__managed = game.modules
        .get(id)
        .api.states.manage(game.actors.getName(character), 'afflicted', { overlay: true });
    }, names);
    const dialog = page.locator('.application.dialog:has(.ces-state-value)');
    await dialog.locator('input[name="formula"]').fill('1d6');
    await dialog.locator('[data-action="add"]').click();
    expect(await page.evaluate(async () => (await (globalThis as any).__managed) as boolean)).toBe(
      true,
    );
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(() =>
        second.evaluate(
          (name) =>
            game.actors
              .getName(name)
              .effects.map((effect: any) => [effect.name, effect.getFlag('core', 'overlay')]),
          WORLD.character,
        ),
      )
      .toEqual([['Afflicted [1d6 vital]', true]]);
    await settled(page, second);
    for (const seen of [page, second]) {
      expect(await changes(seen)).toEqual([`applied afflicted manual ${WORLD.player}`]);
    }
  });
});

test('avec un MJ, une action qui vise le personnage d’un autre passe par lui, et n’est annoncée que là', async ({
  gm,
  player,
}) => {
  await automate(gm.page);
  const uuid = await gm.page.evaluate(async ({ id, character }) => {
    const [item] = await game.actors
      .getName(character)
      .createEmbeddedDocuments('Item', [
        { name: 'Cri d’essai', type: 'action', system: { id: 'cri-essai' } },
      ]);
    await item.createEmbeddedDocuments(
      'ActiveEffect',
      [
        {
          _id: foundry.utils.randomID(),
          name: 'Ralenti',
          statuses: ['slowed'],
          transfer: false,
          flags: { [id]: { apply: { target: 'targets', on: 'use' } } },
        },
      ],
      { keepId: true },
    );
    return item.uuid as string;
  }, names);
  const pages = [gm.page, player.page];
  await settled(...pages);
  for (const page of pages) await listen(page);
  try {
    const aim = (name: string) =>
      player.page.evaluate(
        (name) =>
          canvas.tokens.placeables
            .find((token: any) => token.name === name)
            .setTarget(true, { releaseOthers: true }),
        name,
      );
    for (const [name, writer] of [
      [WORLD.adversary, gm.page],
      [WORLD.ally, player.page],
    ] as const) {
      await aim(name);
      await use(player.page, uuid);
      await expect.poll(async () => (await read(gm.page, name)).states).toEqual(['slowed']);
      await settled(player.page, gm.page);
      for (const page of pages) {
        expect(await rules(page)).toEqual(page === writer ? ['done action.use'] : []);
        expect(await changes(page)).toHaveLength(1);
      }
    }
  } finally {
    for (const page of pages) await unlisten(page);
  }
});

test('sans MJ, « Décider maintenant » n’ouvre rien et une seule carte alerte les joueurs', async ({
  browser,
  gm,
  player,
}) => {
  await begin(gm.page, player.page);
  await later(player.page);
  await tab(player.page, 'chat');
  await expect(button(player.page)).toBeEnabled();
  await withoutGM({ browser, gm, player }, async (second) => {
    const alerts = second.locator('#chat .chat-message').filter({ hasText: /No GM|Aucun MJ/ });
    await tab(second, 'chat');
    await button(player.page).click();
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toContainText(WORLD.character);
    await button(player.page).click();
    await settled(player.page, second);
    await expect(alerts).toHaveCount(1);
    expect(await windowOf(player.page).count()).toBe(0);
    expect(await points(second)).toEqual(BEFORE);
  });
});

/** Les cartes d'alerte du journal : leur texte. */
const alerts = (page: Page): Promise<string[]> =>
  page.evaluate(
    (id) =>
      game.messages.contents
        .filter((message: any) => message.flags[id]?.noGM)
        .map((message: any) => {
          const box = document.createElement('div');
          box.innerHTML = message.content;
          return box.textContent as string;
        }),
    MODULE_ID,
  );

/** Les deux joueurs voient ces cartes, une par cause, chacune avec ces mots. */
async function expectAlerts(pages: Page[], expected: string[][]) {
  await expect.poll(async () => (await alerts(pages[0]!)).length).toBe(expected.length);
  await settled(...pages);
  for (const page of pages) {
    const seen = await alerts(page);
    expect(seen).toHaveLength(expected.length);
    for (const [index, words] of expected.entries()) {
      for (const word of words) expect(seen[index]).toContain(word);
    }
  }
}

/** Une infusion à points de l'allié, avec une cible en plus chez l'adversaire, que le joueur ne possède pas. */
const shared = (gm: Page) =>
  gm.evaluate(
    async ({ id, character, ally, adversary }) => {
      const { infusions } = game.modules.get(id).api;
      const actor = (name: string) => game.actors.getName(name);
      const author = actor(character);
      const main = await infusions.infuse(author, { surge: 'grv', points: 2, into: actor(ally) });
      const parent = main.change.after.id as string;
      await infusions.infuse(author, { surge: 'grv', into: actor(adversary), parent });
      return parent;
    },
    { id: MODULE_ID, ...WORLD },
  );

test('avec un MJ, un geste sur le personnage d’un autre passe par lui, sans carte', async ({
  gm,
  player,
}) => {
  const result = await player.page.evaluate(
    async ({ id, adversary }) =>
      (await game.modules.get(id).api.states.apply(game.actors.getName(adversary), 'prone')).ok,
    names,
  );
  expect(result).toBe(true);
  await settled(gm.page, player.page);
  expect(await alerts(player.page)).toEqual([]);
});

test('sans MJ, un geste refusé prévient les deux joueurs, une seule fois', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  await withoutGM({ browser, gm, player }, async (second) => {
    const pages = [player.page, second];
    const gestures = () =>
      player.page.evaluate(async ({ id, character, adversary }) => {
        const { api } = game.modules.get(id);
        const foe = game.actors.getName(adversary);
        const state = await api.states.apply(foe, 'prone');
        const rule = await api.rules.run({ rule: 'life.return', actor: foe.uuid, data: {} });
        const author = game.actors.getName(character);
        const infused = await api.infusions.infuse(author, {
          surge: 'grv',
          points: 1,
          into: foe,
        });
        return [state.refused, rule, infused.refused];
      }, names);
    expect(await gestures()).toEqual(['noGM', null, 'noGM']);
    expect(await gestures()).toEqual(['noGM', null, 'noGM']);
    await expectAlerts(pages, [[WORLD.adversary], [WORLD.adversary], [WORLD.adversary]]);
    await tab(second, 'chat');
    await expect(second.locator('#chat .chat-message:has(.ces-no-gm)')).toHaveCount(3);
  });
});

for (const gesture of ['retirée à la main', 'finie'] as const) {
  test(`sans MJ, une infusion partagée ${gesture} laisse des effets sans origine : une carte les nomme`, async ({
    browser,
    gm,
    player,
  }) => {
    const parent = await shared(gm.page);
    await withoutGM({ browser, gm, player }, async (second) => {
      await player.page.evaluate(
        async ({ id, parent, gesture }) => {
          const { infusions } = game.modules.get(id).api;
          if (gesture === 'finie') await infusions.end(parent);
          else await (await (globalThis as any).fromUuid(infusions.get(parent).effect)).delete();
        },
        { id: MODULE_ID, parent, gesture },
      );
      await expectAlerts([player.page, second], [[WORLD.adversary]]);
    });
  });
}

test('sans MJ, une rencontre qui avance prévient une fois, et nomme qui attend', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  await gm.page.evaluate(async ({ id, character }) => {
    const actor = game.actors.getName(character);
    await game.modules
      .get(id)
      .api.states.apply(actor, 'afflicted', { value: { formula: '1d4', damageType: 'vital' } });
  }, names);
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await withoutGM({ browser, gm, player }, async (second) => {
    const row = (page: Page, name: string) =>
      page.locator('#combat li.combatant').filter({ hasText: name });
    await row(player.page, WORLD.character).locator('[data-action="activateCombatant"]').click();
    await expectAlerts([player.page, second], [[WORLD.character]]);
    await row(player.page, WORLD.ally).locator('[data-action="activateCombatant"]').click();
    await settled(player.page, second);
    await expectAlerts([player.page, second], [[WORLD.character]]);
  });
});

test('sans MJ, une illusion simple est posée sans image, et tous le savent ; l’image d’une illusion finie s’en va au retour du MJ', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  // Une illusion déjà montrée, dont la tuile restera sans MJ pour la retirer.
  const { item, shown } = await gm.page.evaluate(
    async ([id, name]) => {
      const actor = game.actors.getName(name);
      const infuses = { surge: 'ath', into: ['location'], tile: {} };
      const [item] = await actor.createEmbeddedDocuments('Item', [
        {
          name: 'Illusion (essai)',
          type: 'action',
          system: { id: 'essai-illusion' },
          flags: { [id]: { action: { infuses } } },
        },
      ]);
      const { api } = game.modules.get(id);
      const into = { location: 'Caisse' };
      const options = { surge: 'ath', points: 1, into, origin: item.uuid };
      const { change } = await api.infusions.infuse(actor, options);
      const [tile] = await game.scenes.active.createEmbeddedDocuments('Tile', [
        { texture: { src: 'icons/svg/barrel.svg' }, x: 500, y: 500, width: 100, height: 100 },
      ]);
      await fromUuidSync(change.after.effect).update({
        [`flags.${id}.infusion.tile`]: tile.uuid,
      });
      await tile.update({ [`flags.${id}.infusion`]: change.after.id });
      await actor.update({ [`flags.${id}.pending.essai`]: { points: 1, item: item.uuid } });
      return { item: item.uuid as string, shown: change.after.id as string };
    },
    [MODULE_ID, WORLD.character] as const,
  );
  const cards = (page: Page) => page.locator('.ces-no-gm');
  const tiles = (page: Page) => page.evaluate(() => game.scenes.active.tiles.size as number);

  await withoutGM({ browser, gm, player }, async (second) => {
    await player.page.evaluate(
      ([id, item, name]) => {
        const { api } = game.modules.get(id);
        const into = { location: 'Tonneau' };
        return api.rules.run({
          rule: 'infusion.place',
          actor: game.actors.getName(name).uuid,
          data: { request: 'essai', item, points: 1, surge: 'ath', into, more: [], targets: [] },
        });
      },
      [MODULE_ID, item, WORLD.character] as const,
    );
    await expect(cards(second).filter({ hasText: 'only a GM can show' }).first()).toBeAttached();
    await player.page.evaluate(([id, shown]) => game.modules.get(id).api.infusions.end(shown), [
      MODULE_ID,
      shown,
    ] as const);
    await expect(cards(second).filter({ hasText: 'It goes away when' }).first()).toBeAttached();
    expect(await tiles(second)).toBe(1);
  });
  await expect.poll(() => tiles(gm.page)).toBe(0);
});

test('sans MJ, un jeton n’est pas créé : l’investiture est rendue, et tous le savent', async ({
  browser,
  gm,
  player,
}) => {
  await automate(gm.page);
  await gm.page.evaluate(
    async ([id, name]) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.resources.inv.max': { override: 5, useOverride: true } });
      await actor.update({ 'system.resources.inv.value': 5 });
      const steps = [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }];
      const value = { min: 1, max: 5, actual: 2 };
      const infuses = { surge: 'ath', into: ['character'], token: {} };
      const activation = {
        type: 'utility',
        cost: { type: 'act', value: 1 },
        consumption: [{ type: 'resource', resource: 'inv', value, matchDocument: { steps } }],
      };
      await actor.createEmbeddedDocuments('Item', [
        {
          name: 'Jeton (essai)',
          type: 'action',
          system: { id: 'essai-jeton', activation },
          flags: { [id]: { action: { infuses } } },
        },
      ]);
    },
    [MODULE_ID, WORLD.character] as const,
  );
  await withoutGM({ browser, gm, player }, async (second) => {
    await player.page.evaluate((name) => {
      const actor = game.actors.getName(name);
      void actor.useItem(actor.items.find((each: any) => each.system.id === 'essai-jeton'));
    }, WORLD.character);
    await player.page.locator('.item-consume [data-action="continue"]').click();
    const card = second.locator('.ces-no-gm').filter({ hasText: 'Only a GM can create the token' });
    await expect(card.first()).toBeAttached();
    await expect
      .poll(() =>
        second.evaluate(
          (name) => game.actors.getName(name).system.resources.inv.value as number,
          WORLD.character,
        ),
      )
      .toBe(5);
    await expect(player.page.locator('.ces-picture-window')).toHaveCount(0);
  });
});
