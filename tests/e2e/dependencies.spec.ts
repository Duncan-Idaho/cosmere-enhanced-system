// Ce que Foundry, le système et Advanced Encounters font, et sur quoi l'API du socle est bâtie (docs/api.md, § 1).
// Ces essais ne touchent pas à notre module (leurs changements visent un drapeau `essai`, qu'il ne lit pas) : ils échouent quand une dépendance change un de ces comportements.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { GROUPS, setModules } from './modules';
import { MODULE_ID, WORLD } from './world';

test('un changement d’effet qui vise un drapeau s’applique en mémoire, sans rien enregistrer', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(
    async ({ id, names }) => {
      const actor = game.actors.getName(names.character);
      const flag = (key: string, mode: number, value: string) => ({
        key: `flags.${id}.essai.${key}`,
        mode,
        value,
      });
      await actor.createEmbeddedDocuments('ActiveEffect', [
        {
          name: 'Essai drapeau',
          changes: [
            flag('sum', 2, '2'),
            flag('sum', 2, '3'),
            flag('text', 5, 'advantage'),
            flag('json', 5, '{"kind":"advantage","skills":["ath"]}'),
            flag('list', 2, '[{"kind":"advantage"}]'),
            flag('list', 2, '[{"kind":"penalty","value":1}]'),
            flag('custom', 0, 'x'),
            flag('upgrade', 4, '3'),
          ],
        },
      ]);
      // Un effet porté par un objet contribue de la même façon.
      const [item] = await actor.createEmbeddedDocuments('Item', [
        { name: 'Objet d’essai', type: 'equipment' },
      ]);
      await item.createEmbeddedDocuments('ActiveEffect', [
        { name: 'Effet d’objet', transfer: true, changes: [flag('list', 2, '[{"kind":"note"}]')] },
      ]);
    },
    { id: MODULE_ID, names: WORLD },
  );
  await settled(gm.page, player.page);

  for (const { page } of [gm, player]) {
    const seen = await page.evaluate(
      ({ id, names }) => {
        const actor = game.actors.getName(names.character);
        return {
          memory: actor.flags[id]?.essai,
          stored: actor._source.flags[id] ?? null,
        };
      },
      { id: MODULE_ID, names: WORLD },
    );
    expect(seen).toEqual({
      memory: {
        sum: 5,
        text: 'advantage',
        json: { kind: 'advantage', skills: ['ath'] },
        list: [{ kind: 'advantage' }, { kind: 'penalty', value: 1 }, { kind: 'note' }],
      },
      stored: null,
    });
  }
});

test('vitesse : un effet change le bonus, ni la moitié ni le zéro ne se disent dans les champs du système', async ({
  gm,
  player,
}) => {
  const rate = (page: Page) =>
    page.evaluate((names) => {
      const { derived, bonus, value } = game.actors.getName(names.character).system.movement.walk
        .rate;
      return { derived, bonus, value };
    }, WORLD);
  const withEffect = async (changes: { key: string; mode: number; value: string }[]) => {
    const id = await gm.page.evaluate(
      async ({ names, changes }) => {
        const actor = game.actors.getName(names.character);
        const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [
          { name: 'Essai vitesse', changes },
        ]);
        return effect.id as string;
      },
      { names: WORLD, changes },
    );
    await settled(gm.page, player.page);
    const seen = [await rate(gm.page), await rate(player.page)];
    await gm.page.evaluate(
      ({ names, id }) => game.actors.getName(names.character).effects.get(id).delete(),
      { names: WORLD, id },
    );
    await settled(gm.page, player.page);
    expect(seen[1]).toEqual(seen[0]);
    return seen[0];
  };
  const walk = 'system.movement.walk.rate';

  expect(await rate(gm.page)).toEqual({ derived: 25, bonus: 0, value: 25 });
  // −5 après s'être relevé : le bonus le porte.
  expect(await withEffect([{ key: `${walk}.bonus`, mode: 2, value: '-5' }])).toEqual({
    derived: 25,
    bonus: -5,
    value: 20,
  });
  // La moitié : la valeur dérivée est recalculée après les effets, la valeur nette n'a pas de mutateur.
  expect(await withEffect([{ key: `${walk}.derived`, mode: 1, value: '0.5' }])).toEqual({
    derived: 25,
    bonus: 0,
    value: 25,
  });
  expect(await withEffect([{ key: `${walk}.value`, mode: 1, value: '0.5' }])).toEqual({
    derived: 25,
    bonus: 0,
    value: 25,
  });
  // Zéro forcé : un bonus s'y ajoute encore.
  expect(
    await withEffect([
      { key: `${walk}.override`, mode: 5, value: '0' },
      { key: `${walk}.useOverride`, mode: 5, value: 'true' },
      { key: `${walk}.bonus`, mode: 2, value: '10' },
    ]),
  ).toEqual({ derived: 25, bonus: 10, value: 10 });
});

test(
  'une règle d’objet au type d’un module rend l’objet invalide une fois ce module coupé',
  { tag: '@rule' },
  async ({ gm, player }) => {
    const pages = [gm.page, player.page];
    const NAMES = ['Règle action du module', 'Règle événement du module', 'Règle du système'];
    const read = (page: Page) =>
      page.evaluate(
        ({ names, items }) => {
          const actor = game.actors.getName(names.character);
          return {
            valid: items.filter((name) => actor.items.getName(name)),
            invalid: [...actor.items.invalidDocumentIds]
              .map((id: string) => actor.items.getInvalid(id).name as string)
              .sort(),
          };
        },
        { names: WORLD, items: NAMES },
      );

    await gm.page.evaluate(
      async ({ names, items }) => {
        const rule = (event: string, handler: any) => {
          const id = foundry.utils.randomID();
          return { [id]: { id, event, handler } };
        };
        const macro = {
          type: 'execute-macro',
          inline: true,
          macro: { type: 'script', command: '' },
        };
        const events = [
          rule('use', { type: 'ces-banc-regle-note', text: 'x' }),
          rule('ces-banc-regle-event', macro),
          rule('use', macro),
        ];
        await game.actors.getName(names.character).createEmbeddedDocuments(
          'Item',
          items.map((name, index) => ({ name, type: 'action', system: { events: events[index] } })),
        );
      },
      { names: WORLD, items: NAMES },
    );
    expect(await read(gm.page)).toEqual({ valid: NAMES, invalid: [] });

    try {
      await setModules(pages, []);
      for (const page of pages) {
        expect(await read(page)).toEqual({
          valid: ['Règle du système'],
          invalid: ['Règle action du module', 'Règle événement du module'],
        });
      }
    } finally {
      // Le module revenu, les objets aussi : la remise à zéro du banc les retire alors.
      await setModules(pages, GROUPS['@rule']);
    }
    expect(await read(gm.page)).toEqual({ valid: NAMES, invalid: [] });
  },
);

test(
  'un effet rangé dans une action n’agit pas sur son porteur ; copié sur lui, il agit',
  { tag: '@rule' },
  async ({ gm, player }) => {
    const read = (page: Page) =>
      page.evaluate(
        ({ id, names }) => {
          const actor = game.actors.getName(names.character);
          return {
            statuses: [...actor.statuses],
            essai: actor.flags[id]?.essai ?? null,
            speed: actor.system.movement.walk.rate.value,
          };
        },
        { id: MODULE_ID, names: WORLD },
      );
    const itemId = await gm.page.evaluate(
      async ({ id, names }) => {
        const actor = game.actors.getName(names.character);
        const [item] = await actor.createEmbeddedDocuments('Item', [
          { name: 'Action à effet', type: 'action' },
        ]);
        await item.createEmbeddedDocuments('ActiveEffect', [
          {
            // Un effet à un seul état sans identifiant fait échouer la création (système 3.1.2).
            _id: foundry.utils.randomID(),
            name: 'Effet modèle',
            transfer: false,
            statuses: ['braced'],
            changes: [
              {
                key: `flags.${id}.essai`,
                mode: 2,
                value: '[{"kind":"disadvantage","attack":true}]',
              },
              { key: 'system.movement.walk.rate.bonus', mode: 2, value: '-5' },
            ],
          },
        ]);
        return item.id as string;
      },
      { id: MODULE_ID, names: WORLD },
    );
    await settled(gm.page, player.page);
    for (const { page } of [gm, player]) {
      expect(await read(page)).toEqual({ statuses: [], essai: null, speed: 25 });
    }

    // La fiche de l'objet le montre, chez le joueur, dans son onglet d'effets.
    const sheetId = await player.page.evaluate(
      async ({ names, itemId }) => {
        const item = game.actors.getName(names.character).items.get(itemId);
        await item.sheet.render(true);
        return item.sheet.id as string;
      },
      { names: WORLD, itemId },
    );
    const sheet = player.page.locator(`[id="${sheetId}"]`);
    await sheet.locator('nav [data-tab="effects"]').first().click();
    await expect(sheet.getByText('Effet modèle')).toBeVisible();

    // À l'usage : la copie sur le personnage, l'action pour origine.
    await gm.page.evaluate(
      async ({ names, itemId }) => {
        const actor = game.actors.getName(names.character);
        const item = actor.items.get(itemId);
        const data = item.effects.contents[0].toObject();
        await actor.createEmbeddedDocuments('ActiveEffect', [
          { ...data, _id: foundry.utils.randomID(), origin: item.uuid },
        ]);
      },
      { names: WORLD, itemId },
    );
    await settled(gm.page, player.page);
    for (const { page } of [gm, player]) {
      expect(await read(page)).toEqual({
        statuses: ['braced'],
        essai: [{ kind: 'disadvantage', attack: true }],
        speed: 20,
      });
    }
  },
);

test(
  'une condition complétée par un module, posée à la souris, porte son changement',
  { tag: '@rule' },
  async ({ gm, player }) => {
    const page = player.page;
    const point = await page.evaluate((name) => {
      const token = canvas.tokens.placeables.find((token: any) => token.name === name);
      const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
      return { x, y };
    }, WORLD.character);
    await page.mouse.move(point.x, point.y);
    await page.mouse.click(point.x, point.y, { button: 'right' });
    const hud = page.locator('#token-hud');
    await hud.locator('[data-action="togglePalette"][data-palette="effects"]').click();
    // Prone, condition du système ; un état qu'un module ajoute à la palette.
    await hud.locator('.status-effects [data-status-id="prone"]').click();
    await hud.locator('.status-effects [data-status-id="bancetat"]').click();

    const read = (session: Page) =>
      session.evaluate(
        ({ id, names }) => {
          const actor = game.actors.getName(names.character);
          return {
            statuses: [...actor.statuses].sort(),
            conditions: actor.effects.map((effect: any) => effect.isCondition as boolean),
            essai: actor.flags[id]?.essai ?? null,
            stored: actor._source.flags[id] ?? null,
          };
        },
        { id: MODULE_ID, names: WORLD },
      );
    const expected = {
      statuses: ['bancetat', 'prone'],
      conditions: [true, true],
      essai: [
        { kind: 'advantage', attack: 'melee', reach: true },
        { kind: 'disadvantage', attack: true },
      ],
      stored: null,
    };
    await expect.poll(() => read(gm.page)).toEqual(expected);
    await settled(page, gm.page);
    expect(await read(page)).toEqual(expected);
  },
);

/** Relève, dans une page, les événements de rencontre dans l'ordre, par étape. */
const record = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    g.__turns = [];
    if (g.__turnsRecording) return;
    g.__turnsRecording = true;
    const name = (id: string | null) => (id ? game.combat?.combatants.get(id)?.name : '–');
    const local = ['combatStart', 'combatRound', 'combatTurn', 'deleteCombat'];
    g.__turnsOriginal = { call: Hooks.call, callAll: Hooks.callAll };
    for (const method of ['call', 'callAll'] as const) {
      const original = Hooks[method].bind(Hooks);
      Hooks[method] = (hook: string, ...args: any[]) => {
        if (hook === 'combatTurnChange') {
          g.__turns.push(`${hook} ${name(args[1].combatantId)} > ${name(args[2].combatantId)}`);
        } else if (hook === 'updateCombatant') {
          if (args[1]?.flags?.['cosmere-rpg']?.activated === true) {
            g.__turns.push(`activated ${args[0].name}`);
          }
        } else if (local.includes(hook) || hook.startsWith('cosmere-rpg.combat')) {
          g.__turns.push(hook);
        }
        return original(hook, ...args);
      };
    }
  });

// Les pages servent aux essais suivants : `Hooks` y retrouve ses fonctions.
test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) {
    await page.evaluate(() => {
      const g = globalThis as any;
      if (!g.__turnsRecording) return;
      Object.assign(Hooks, g.__turnsOriginal);
      g.__turnsRecording = false;
    });
  }
});

/** Ce que la page a relevé depuis le dernier appel. */
const step = async (page: Page, others: Page[] = []) => {
  await settled(page, ...others);
  return page.evaluate(() => (globalThis as any).__turns.splice(0) as string[]);
};

async function seat(gm: Page, player: Page) {
  for (const page of [gm, player]) await record(page);
  const ids = await gm.evaluate(async (names) => {
    const scene = game.scenes.active;
    const combat = await Combat.create({ scene: scene.id, active: true });
    const tokens = [names.character, names.adversary, names.ally].map((name) =>
      scene.tokens.getName(name),
    );
    const combatants = await combat.createEmbeddedDocuments(
      'Combatant',
      tokens.map((token: any) => ({
        tokenId: token.id,
        sceneId: scene.id,
        actorId: token.actorId,
      })),
    );
    // Foundry 14 ne les rend pas toujours dans l'ordre demandé.
    return tokens.map(
      (token: any) =>
        combatants.find((combatant: any) => combatant.tokenId === token.id).id as string,
    );
  }, WORLD);
  for (const page of [gm, player]) {
    await page.locator('#sidebar [data-tab="combat"]').first().click();
    await expect(page.locator('#combat li.combatant')).toHaveCount(3);
  }
  const row = (page: Page, index: number) =>
    page.locator(`#combat li.combatant[data-combatant-id="${ids[index]}"]`);
  return {
    activate: (page: Page, index: number) =>
      row(page, index).locator('[data-action="activateCombatant"]').click(),
  };
}

const HERO = WORLD.character;
const FOE = WORLD.adversary;
const ALLY = WORLD.ally;

test('tours, système seul : prendre son tour n’écrit qu’un drapeau, aucune fin de tour', async ({
  gm,
  player,
}) => {
  const { activate } = await seat(gm.page, player.page);
  await step(gm.page, [player.page]);
  await step(player.page);

  await gm.page.locator('#combat [data-action="startCombat"]').click();
  await expect.poll(() => gm.page.evaluate(() => game.combat.round)).toBe(1);
  // Le système annonce le début du round avant l'écriture : avec l'ancien round.
  expect(await step(gm.page, [player.page])).toEqual([
    'combatStart',
    'cosmere-rpg.combatRoundStart',
    `combatTurnChange – > ${HERO}`,
  ]);
  expect(await step(player.page)).toEqual([`combatTurnChange – > ${HERO}`]);

  await activate(player.page, 0);
  await expect.poll(() => gm.page.evaluate(() => game.combat.turns[0].activated)).toBe(true);
  expect(await step(player.page, [gm.page])).toEqual([`activated ${HERO}`]);
  expect(await step(gm.page)).toEqual([`activated ${HERO}`]);

  // Le tour suivant commence : rien ne dit que le précédent est fini.
  await activate(gm.page, 1);
  await expect
    .poll(() => gm.page.evaluate(() => game.combat.turns.filter((c: any) => c.activated).length))
    .toBe(2);
  expect(await step(gm.page, [player.page])).toEqual([`activated ${FOE}`]);
  expect(await step(player.page)).toEqual([`activated ${FOE}`]);
  expect(await gm.page.evaluate(() => game.combat.turn)).toBe(0);

  await gm.page.locator('#combat button[data-action="nextRound"]').click();
  await expect.poll(() => gm.page.evaluate(() => game.combat.round)).toBe(2);
  expect(await step(gm.page, [player.page])).toEqual([
    'cosmere-rpg.combatRoundEnd',
    'combatRound',
    'cosmere-rpg.combatRoundStart',
    `combatTurnChange ${HERO} > ${HERO}`,
  ]);
  expect(await step(player.page)).toEqual([`combatTurnChange ${HERO} > ${HERO}`]);
});

test(
  'tours, Advanced Encounters : chaque changement de tour est annoncé, avec qui finit et qui commence',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const { activate } = await seat(gm.page, player.page);
    const current = () => gm.page.evaluate(() => (game.combat.combatant?.name ?? null) as string);
    /** Les annonces de tour, sans les drapeaux « a joué », écrits à côté sans ordre garanti. */
    const turns = async (page: Page, others: Page[] = []) =>
      (await step(page, others)).filter((line) => !line.startsWith('activated'));
    await step(gm.page, [player.page]);
    await step(player.page);

    await gm.page.locator('#combat [data-action="startCombat"]').click();
    await expect.poll(() => gm.page.evaluate(() => game.combat.round)).toBe(1);
    expect(await turns(gm.page, [player.page])).toEqual(['combatStart', 'combatTurnChange – > –']);
    expect(await turns(player.page)).toEqual(['combatTurnChange – > –']);
    expect(await gm.page.evaluate(() => game.combat.turn)).toBeNull();

    await activate(player.page, 0);
    await expect.poll(current).toBe(HERO);
    expect(await turns(player.page, [gm.page])).toEqual([
      'combatTurn',
      `combatTurnChange – > ${HERO}`,
    ]);
    expect(await turns(gm.page)).toEqual([`combatTurnChange – > ${HERO}`]);

    await player.page.locator('#combat button[data-action="nextTurn"]').click();
    await expect.poll(current).toBeNull();
    expect(await turns(gm.page, [player.page])).toEqual([`combatTurnChange ${HERO} > –`]);
    expect(await turns(player.page)).toEqual([`combatTurnChange ${HERO} > –`]);

    await activate(gm.page, 1);
    await expect.poll(current).toBe(FOE);
    expect(await turns(gm.page, [player.page])).toEqual([
      'combatTurn',
      `combatTurnChange – > ${FOE}`,
    ]);
    await turns(player.page);

    // Un tour pris sans finir le précédent : une seule annonce porte la fin et le début.
    await activate(gm.page, 2);
    await expect.poll(current).toBe(ALLY);
    expect(await turns(gm.page, [player.page])).toEqual([
      'combatTurn',
      `combatTurnChange ${FOE} > ${ALLY}`,
    ]);
    expect(await turns(player.page)).toEqual([`combatTurnChange ${FOE} > ${ALLY}`]);

    // Round suivant, un tour en cours : la fin du tour, puis le round. Les hooks de round du système ne partent plus.
    await gm.page.locator('#combat button[data-action="nextRound"]').click();
    await expect.poll(() => gm.page.evaluate(() => game.combat.round)).toBe(2);
    expect(await turns(gm.page, [player.page])).toEqual([
      `combatTurnChange ${ALLY} > –`,
      'combatRound',
      'combatTurnChange – > –',
    ]);
    expect(await turns(player.page)).toEqual([
      `combatTurnChange ${ALLY} > –`,
      'combatTurnChange – > –',
    ]);

    // Fin de rencontre, un tour en cours : aucune annonce de fin de tour.
    await activate(player.page, 0);
    await expect.poll(current).toBe(HERO);
    await turns(gm.page, [player.page]);
    await turns(player.page);
    await gm.page.evaluate(() => game.combat.delete());
    await expect.poll(() => gm.page.evaluate(() => game.combats.size)).toBe(0);
    expect(await turns(gm.page, [player.page])).toEqual(['deleteCombat']);
    expect(await turns(player.page)).toEqual(['deleteCombat']);
  },
);

test('un réglage qu’aucun module ne déclare se lit typé dans le stockage du monde', async ({
  gm,
}) => {
  // La reprise des anciens réglages lit ceux d'un module dont la nouvelle version ne les déclare plus.
  const read = await gm.page.evaluate(async () => {
    const keys = { flag: false, choice: 'combat' };
    const created = [];
    for (const [key, value] of Object.entries(keys)) {
      created.push(
        await (globalThis as any).Setting.create({
          key: `module-d-essai.${key}`,
          value: JSON.stringify(value),
        }),
      );
    }
    const storage = game.settings.storage.get('world');
    const values = Object.keys(keys).map(
      (key) => storage.getSetting(`module-d-essai.${key}`)?.value,
    );
    for (const setting of created) await setting.delete();
    return [...values, storage.getSetting('module-d-essai.absent')?.value ?? null];
  });
  expect(read).toEqual([false, 'combat', null]);
});
