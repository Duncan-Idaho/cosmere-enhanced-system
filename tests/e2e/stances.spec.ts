// Règles `braced.end`, `stance.combatEnd` et `action.use` (posture) : en manuel elles sont annoncées et rien ne change ;
// en auto agit l'auteur du geste, ou le MJ actif à la fin d'une rencontre. Aucune carte de chat du module. Les objets sont fictifs ; seuls leurs identifiants sont ceux
// du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { attendrePret } from './kit/foundry.mjs';
import { HANDBOOK } from './modules';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };
const RULES = ['braced.end', 'stance.combatEnd', 'action.use'];

const setRules = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(
    async ({ id, rules, mode }) =>
      game.settings.set(id, 'automation', {
        default: 'manual',
        rules: Object.fromEntries(rules.map((rule: string) => [rule, mode])),
      }),
    { id: MODULE_ID, rules: RULES, mode },
  );

/** Un talent de posture et son action, et une frappe d'essai. */
const equip = (page: Page) =>
  page.evaluate(async ({ character }) => {
    const actor = game.actors.getName(character);
    const items = await actor.createEmbeddedDocuments('Item', [
      {
        name: 'Posture d’essai',
        type: 'talent',
        system: { id: 'flamestance', modality: 'stance' },
      },
      {
        name: 'Frappe d’essai',
        type: 'action',
        system: { id: 'frappe-essai', damage: { formula: '1d6', type: 'keen' } },
      },
    ]);
    // L'ordre rendu n'est pas garanti.
    const talent = items.find((item: any) => item.type === 'talent');
    const strike = items.find((item: any) => item.type === 'action');
    const [action] = await talent.createEmbeddedDocuments('Item', [
      { name: 'Prendre la posture d’essai', type: 'action', system: { id: 'flamestance' } },
    ]);
    return {
      talent: talent.id as string,
      action: action.uuid as string,
      strike: strike.uuid as string,
    };
  }, names);

const brace = (page: Page) =>
  page.evaluate(
    async ({ id, character }) =>
      game.modules.get(id).api.states.apply(game.actors.getName(character), 'braced'),
    names,
  );

const read = (page: Page) =>
  page.evaluate(({ id, character }) => {
    const actor = game.actors.getName(character);
    return {
      braced: actor.statuses.has('braced') as boolean,
      stance: game.modules.get(id).api.stance(actor) as string | null,
    };
  }, names);

/** Les annonces de règle dans cette page : chez l'auteur d'un geste, chez le MJ pour la fin d'une rencontre. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__rules = [];
    g.__ruleHook = Hooks.on(`${id}.rule`, (event: any) =>
      g.__rules.push(`${event.phase} ${event.rule}`),
    );
  }, MODULE_ID);

const announced = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as any).__rules.splice(0));

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) {
    await page.evaluate((id) => {
      const g = globalThis as any;
      if (g.__ruleHook) Hooks.off(`${id}.rule`, g.__ruleHook);
      delete g.__ruleHook;
    }, MODULE_ID);
  }
});

/** Un joueur ne déplace pas son jeton dans un jeu en pause. */
const unpause = (page: Page) =>
  page.evaluate(async () => game.togglePause(false, { broadcast: true }));

const position = (page: Page) =>
  page.evaluate((name) => canvas.scene.tokens.getName(name).y as number, WORLD.character);

/** Le joueur ferme ses fenêtres et fait glisser son jeton d'une case à la souris. */
async function step(page: Page) {
  const point = await page.evaluate(async (name) => {
    await game.actors.getName(name).sheet.close();
    const token = canvas.tokens.placeables.find((token: any) => token.name === name);
    return canvas.clientCoordinatesFromCanvas(token.center);
  }, WORLD.character);
  const before = await position(page);
  const cell = await page.evaluate(() => canvas.grid.size * canvas.stage.scale.y);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y + cell, { steps: 10 });
  // Foundry ignore un mouvement trop proche du précédent : attendre l'aperçu, puis redonner le dernier.
  await page.waitForFunction(() => canvas.tokens.preview.children.length > 0);
  await page.mouse.move(point.x, point.y + cell);
  await page.mouse.up();
  await expect.poll(() => position(page)).not.toBe(before);
}

/** Le joueur utilise une action depuis sa fiche. */
async function useFromSheet(page: Page, uuid: string) {
  const sheetId = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, WORLD.character);
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
}

const startCombat = (page: Page) =>
  page.evaluate(async ({ character }) => {
    const actor = game.actors.getName(character);
    const combat = await Combat.create({ scene: canvas.scene.id, active: true });
    const [token] = actor.getActiveTokens(false, true);
    await combat.createEmbeddedDocuments('Combatant', [{ actorId: actor.id, tokenId: token.id }]);
  }, names);

const endCombat = (page: Page) => page.evaluate(async () => game.combat.delete());

const setStance = (page: Page) =>
  page.evaluate(
    async ({ character }) => game.actors.getName(character).setMode('stance', 'flamestance'),
    names,
  );

test('en manuel, rien ne change : les règles sont seulement annoncées', async ({ gm, player }) => {
  const pages = [gm.page, player.page];
  await unpause(gm.page);
  await setRules(gm.page, 'manual');
  const items = await equip(gm.page);
  for (const page of pages) await listen(page);
  await brace(gm.page);

  await useFromSheet(player.page, items.action);
  await settled(...pages);
  expect(await read(gm.page)).toEqual({ braced: true, stance: null });
  expect(await announced(gm.page)).toEqual([]);
  expect(await announced(player.page)).toEqual(['due action.use']);

  await step(player.page);
  await settled(...pages);
  expect(await announced(gm.page)).toEqual([]);
  expect(await announced(player.page)).toEqual(['due braced.end']);

  await startCombat(gm.page);
  await setStance(gm.page);
  await endCombat(gm.page);
  await settled(...pages);
  expect((await announced(gm.page)).sort()).toEqual(['due braced.end', 'due stance.combatEnd']);
  expect(await read(player.page)).toEqual({ braced: true, stance: 'flamestance' });
});

test('en auto, la posture se prend à l’usage, et finit avec la rencontre', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await setRules(gm.page, 'auto');
  const items = await equip(gm.page);
  for (const page of pages) await listen(page);

  await useFromSheet(player.page, items.action);
  await expect.poll(async () => (await read(player.page)).stance).toBe('flamestance');
  await settled(...pages);
  expect(await announced(gm.page)).toEqual([]);
  expect(await announced(player.page)).toEqual(['done action.use']);

  await startCombat(gm.page);
  await endCombat(gm.page);
  await expect.poll(async () => (await read(player.page)).stance).toBeNull();
  await settled(...pages);
  expect(await announced(gm.page)).toEqual(['done stance.combatEnd']);
});

test('en auto, Braced finit au déplacement, à l’attaque et avec la rencontre', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await unpause(gm.page);
  await setRules(gm.page, 'auto');
  const items = await equip(gm.page);
  for (const page of pages) await listen(page);
  const ends = async (by: Page, gesture: () => Promise<unknown>) => {
    await brace(gm.page);
    await expect.poll(async () => (await read(player.page)).braced).toBe(true);
    await gesture();
    await expect.poll(async () => (await read(player.page)).braced).toBe(false);
    await settled(...pages);
    for (const page of pages) {
      expect(await announced(page)).toEqual(page === by ? ['done braced.end'] : []);
    }
  };

  const messages = () => gm.page.evaluate(() => game.messages.size as number);
  const before = await messages();
  await ends(player.page, () => step(player.page));
  expect(await messages()).toBe(before);
  await startCombat(gm.page);
  await ends(gm.page, () => endCombat(gm.page));
  expect(await messages()).toBe(before);
  // L'attaque produit la carte du système, et rien d'autre.
  await ends(player.page, () => useFromSheet(player.page, items.strike));
});

test('en auto, à la fin d’une rencontre lancée, les travaux et l’annonce voient Braced et la posture finis', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await setRules(gm.page, 'auto');
  await equip(gm.page);
  await startCombat(gm.page);
  await gm.page.evaluate(async () => game.combat.startCombat());
  await brace(gm.page);
  await setStance(gm.page);
  await settled(...pages);
  await gm.page.evaluate(({ id, character }) => {
    const g = globalThis as any;
    const api = game.modules.get(id).api;
    const look = (from: string) => {
      const actor = game.actors.getName(character);
      g.__seen.push(`${from} ${actor.statuses.has('braced')} ${api.stance(actor)}`);
    };
    g.__seen = [];
    g.__seenOff = api.turns.on('combatEnd', 'ces-banc.fin', () => look('travail'));
    g.__seenHook = Hooks.on(`${id}.turn`, (event: any) => {
      if (event.step === 'combatEnd') look('annonce');
    });
  }, names);

  try {
    await endCombat(gm.page);
    await expect
      .poll(() => gm.page.evaluate(() => (globalThis as any).__seen))
      .toEqual(['travail false null', 'annonce false null']);
    await settled(...pages);
  } finally {
    await gm.page.evaluate((id) => {
      const g = globalThis as any;
      g.__seenOff?.();
      Hooks.off(`${id}.turn`, g.__seenHook);
    }, MODULE_ID);
  }
});

test('retirer le talent de la posture tenue la quitte, et le remettre ne la reprend pas', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await setRules(gm.page, 'manual');
  const items = await equip(gm.page);
  await setStance(gm.page);
  await expect.poll(async () => (await read(player.page)).stance).toBe('flamestance');
  /** Ce que la posture change encore au personnage, et le mode que le système a noté. */
  const state = () =>
    player.page.evaluate(({ id, character }) => {
      const actor = game.actors.getName(character);
      const { rolls = [], costs = [] } = actor.flags[id] ?? {};
      return {
        changes: [...rolls, ...costs].length as number,
        mode: actor.getMode('stance') as string,
      };
    }, names);
  expect((await state()).changes).toBeGreaterThan(0);

  await player.page.evaluate(
    async ({ character, talent }) => game.actors.getName(character).items.get(talent).delete(),
    { ...names, talent: items.talent },
  );
  await expect.poll(state).toEqual({ changes: 0, mode: 'end-stance' });
  await equip(gm.page);
  await settled(...pages);
  expect(await state()).toEqual({ changes: 0, mode: 'end-stance' });
  expect((await read(player.page)).stance).toBeNull();
});

test('dupliquer un personnage en posture n’écrit aucune erreur', async ({ gm }) => {
  const { page } = gm;
  await equip(page);
  await brace(page);
  await setStance(page);
  await page.evaluate(() => {
    ui.sidebar.toggleExpanded(true);
    ui.sidebar.changeTab('actors', 'primary');
  });
  const id = await page.evaluate((name) => game.actors.getName(name).id as string, WORLD.character);
  await page.locator(`#actors [data-entry-id="${id}"]`).click({ button: 'right' });
  await page
    .locator('.context-item')
    .filter({ hasText: /Duplicate|Dupliquer/ })
    .click();

  const copy = () =>
    page.evaluate(
      ({ id, original }) => {
        const actors = [...game.actors].filter((actor: any) => actor.name.startsWith(original));
        /** Ce que la posture change, sans les identifiants, propres à chaque personnage. */
        const values = (actor: any) => {
          const { rolls = [], costs = [] } = actor.flags[id] ?? {};
          return [...rolls, ...costs].map((entry: any) => ({ ...entry, id: null, source: null }));
        };
        return actors.map(values);
      },
      { id: MODULE_ID, original: WORLD.character },
    );
  await expect.poll(async () => (await copy()).length).toBe(2);
  await settled(page);
  const [first, second] = await copy();
  expect(first!.length).toBeGreaterThan(0);
  expect(second).toEqual(first);
});

/**
 * Toutes les postures des talents des paquets de `packageName`, prises à la fiche et quittées en retirant le talent. En
 * auto : les actions du Handbook n'ont pas la modalité, c'est la règle `action.use` qui fait prendre la posture.
 */
async function takeEach(gm: Page, player: Page, packageName: string) {
  const found = await gm.evaluate(async (packageName) => {
    const found: { pack: string; id: string; stance: string }[] = [];
    for (const pack of game.packs) {
      if (pack.metadata.packageName !== packageName || pack.metadata.type !== 'Item') continue;
      for (const doc of await pack.getDocuments()) {
        if (doc.type !== 'talent') continue;
        const actions = [...(doc.items ?? [])];
        if ([doc, ...actions].some((item: any) => item.system.modality === 'stance')) {
          found.push({ pack: pack.collection, id: doc.id, stance: doc.system.id });
        }
      }
    }
    return found;
  }, packageName);

  for (const { pack, id, stance } of found) {
    const item = await gm.evaluate(
      async ({ character, pack, id }) => {
        const data = (await game.packs.get(pack).getDocument(id)).toObject();
        const [talent] = await game.actors
          .getName(character)
          .createEmbeddedDocuments('Item', [data]);
        // Chaque talent de posture contient une seule action : celle qui la fait prendre.
        const [action] = [...talent.items] as any[];
        return { talent: talent.id as string, action: action.uuid as string };
      },
      { ...names, pack, id },
    );
    await useFromSheet(player, item.action);
    await expect.poll(async () => (await read(player)).stance, stance).toBe(stance);
    await player.evaluate(
      async ({ character, talent }) => game.actors.getName(character).items.get(talent).delete(),
      { ...names, talent: item.talent },
    );
    await expect
      .poll(
        () =>
          player.evaluate((name) => game.actors.getName(name).getMode('stance'), WORLD.character),
        stance,
      )
      .toBe('end-stance');
    expect((await read(player)).stance, stance).toBeNull();
  }
  return found.map(({ stance }) => stance).sort();
}

test('les postures du pack du système sont reconnues, et quittées avec leur talent', async ({
  gm,
  player,
}) => {
  await setRules(gm.page, 'auto');
  expect(await takeEach(gm.page, player.page, 'cosmere-rpg')).toEqual([
    'flamestance',
    'ironstance',
    'vigilant-stance',
    'vinestance',
  ]);
});

test('le talent Vinestance du pack du système donne ses défenses tant que la posture est tenue (#78)', async ({
  gm,
  player,
}) => {
  const action = await gm.page.evaluate(async (character) => {
    for (const pack of game.packs) {
      if (pack.metadata.packageName !== 'cosmere-rpg' || pack.metadata.type !== 'Item') continue;
      const doc = (await pack.getDocuments()).find(
        (d: any) => d.type === 'talent' && d.system.id === 'vinestance',
      );
      if (!doc) continue;
      const [talent] = await game.actors
        .getName(character)
        .createEmbeddedDocuments('Item', [doc.toObject()]);
      return ([...talent.items][0] as any).uuid as string;
    }
    throw new Error('talent absent');
  }, WORLD.character);
  const defenses = () =>
    player.page.evaluate((name) => {
      const { phy, cog } = game.actors.getName(name).system.defenses;
      return [phy.value, cog.value] as number[];
    }, WORLD.character);
  const [phy, cog] = await defenses();
  const raised = [phy! + 1, cog! + 1];

  await setRules(gm.page, 'manual');
  await useFromSheet(player.page, action);
  await expect.poll(async () => (await read(player.page)).stance).toBe('vinestance');
  await settled(player.page);
  expect(await defenses()).toEqual([phy, cog]);

  // La posture déjà tenue en profite dès que la règle passe en auto, et après un rechargement.
  await setRules(gm.page, 'auto');
  await expect.poll(defenses).toEqual(raised);
  await player.page.reload();
  await attendrePret(player.page);
  await expect.poll(defenses).toEqual(raised);

  await player.page.evaluate(
    async (name) => game.actors.getName(name).setMode('stance', 'end-stance'),
    WORLD.character,
  );
  await expect.poll(defenses).toEqual([phy, cog]);
});

test(
  'les postures du Handbook sont reconnues, et quittées avec leur talent',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    test.setTimeout(120_000);
    await setRules(gm.page, 'auto');
    const stances = await takeEach(gm.page, player.page, HANDBOOK);
    // Les identifiants sont ceux des livres : seul leur nombre est vérifié.
    expect(stances.length).toBeGreaterThan(0);
  },
);
