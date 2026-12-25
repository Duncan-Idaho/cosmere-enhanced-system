// Les états : lus, posés, retirés et annoncés de la même façon quelle que soit leur voie, chez le MJ et le joueur ; ce
// qu'ils changent est publié en mémoire. Aucune carte de chat, et rien ne change dans la vitesse du système en manuel.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

/** Relève les annonces d'état de cette page. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__changes = [];
    g.__changesHook = Hooks.on(`${id}.stateChange`, (change: any) => g.__changes.push(change));
  }, MODULE_ID);

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) {
    await page.evaluate((id) => {
      const g = globalThis as any;
      if (g.__changesHook) Hooks.off(`${id}.stateChange`, g.__changesHook);
      delete g.__changesHook;
    }, MODULE_ID);
  }
});

/** Les annonces depuis le dernier appel, en court. */
const changes = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (globalThis as any).__changes
      .splice(0)
      .map(
        ({ status, change, isActive, reason, user, actor }: any) =>
          `${change} ${status} ${isActive} ${reason.rule} ${game.users.get(user).name} ${fromUuidSync(actor).name}`,
      ),
  );

const line = (change: string, status: string, active: boolean, rule: string, user: string) =>
  `${change} ${status} ${active} ${rule} ${user} ${WORLD.character}`;

/** Ce que l'API dit d'un état du personnage, sans ce qui dépend du document. */
const read = (page: Page, status: string) =>
  page.evaluate(
    ({ id, character, status }) => {
      const actor = game.actors.getName(character);
      const summary = game.modules.get(id).api.states.get(actor, status);
      return {
        ...summary,
        instances: summary.instances.map(({ carrier, effect, origin, ...rest }: any) => {
          void effect;
          return { ...rest, carrier: carrier.type, origin: origin?.name ?? null };
        }),
        data: actor.flags[id],
        stored: actor._source.flags[id] ?? null,
        systemSpeed: actor.system.movement.walk.rate.value,
        messages: game.messages.size,
      };
    },
    { ...names, status },
  );

async function openPalette(page: Page) {
  const point = await page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((token: any) => token.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x, y };
  }, WORLD.character);
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y, { button: 'right' });
  const hud = page.locator('#token-hud');
  await hud.locator('[data-action="togglePalette"][data-palette="effects"]').click();
  return (status: string) => hud.locator(`.status-effects [data-status-id="${status}"]`).click();
}

async function openSheet(page: Page) {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, WORLD.character);
  const sheet = page.locator(`[id="${id}"]`);
  await sheet.locator('nav [data-tab="effects"]').first().click();
  return (status: string) =>
    sheet.locator(`.conditions-set [data-id="${status}"] [data-action="cycle-condition"]`).click();
}

test('un état se lit de la même façon par la palette, la fiche, une macro, l’API ou un objet', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  for (const page of pages) await listen(page);
  const seen: Record<string, unknown> = {};

  /** Pose, lit chez tous, retire. */
  const compare = async (
    way: string,
    user: string,
    pose: () => Promise<unknown>,
    remove: () => Promise<unknown>,
    rules: [string, string] = ['manual', 'manual'],
  ) => {
    await pose();
    await expect
      .poll(async () => (await read(gm.page, 'prone')).active, { message: way })
      .toBe(true);
    await settled(...pages);
    const [mine, theirs] = [await read(gm.page, 'prone'), await read(player.page, 'prone')];
    expect(theirs, way).toEqual(mine);
    seen[way] = mine;
    for (const page of pages) {
      expect(await changes(page), way).toEqual([line('applied', 'prone', true, rules[0], user)]);
    }
    await remove();
    await expect
      .poll(async () => (await read(gm.page, 'prone')).active, { message: way })
      .toBe(false);
    await settled(...pages);
    for (const page of pages) {
      expect(await changes(page), way).toEqual([line('removed', 'prone', false, rules[1], user)]);
    }
  };

  const palette = await openPalette(player.page);
  await compare(
    'palette',
    WORLD.player,
    () => palette('prone'),
    () => palette('prone'),
  );
  const sheet = await openSheet(gm.page);
  await compare(
    'fiche',
    WORLD.gm,
    () => sheet('prone'),
    () => sheet('prone'),
  );
  const toggle = () =>
    gm.page.evaluate(
      (name) => game.actors.getName(name).toggleStatusEffect('prone'),
      WORLD.character,
    );
  await compare('macro', WORLD.gm, toggle, toggle);
  const call = (method: string) =>
    player.page.evaluate(
      ({ id, character, method }) =>
        game.modules.get(id).api.states[method](game.actors.getName(character), 'prone', {
          reason: { rule: 'banc' },
        }),
      { ...names, method },
    );
  await compare(
    'API',
    WORLD.player,
    () => call('apply'),
    () => call('remove'),
    ['banc', 'banc'],
  );

  const palette13 = seen.palette as any;
  expect(palette13).toMatchObject({
    active: true,
    level: 1,
    instances: [{ carrier: 'actor', removable: true, value: null }],
    data: {
      grants: [{ id: 'state:prone', kind: 'advantage', attack: 'melee', reach: true }],
      speed: { walk: { value: 13, system: 25, movement: 'normal' } },
    },
    stored: null,
    // En manuel : la vitesse du système n'est pas touchée, et aucune carte de chat.
    systemSpeed: 25,
    messages: 0,
  });
  for (const way of ['fiche', 'macro', 'API']) expect(seen[way], way).toEqual(palette13);

  // Porté par un objet, écrit à la main sans numéro de définition.
  const itemId = await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    const [item] = await actor.createEmbeddedDocuments('Item', [
      {
        name: 'Prone',
        type: 'equipment',
        effects: [
          { _id: foundry.utils.randomID(), name: 'Prone', transfer: true, statuses: ['prone'] },
        ],
      },
    ]);
    return item.id as string;
  }, WORLD.character);
  await expect.poll(async () => (await read(player.page, 'prone')).active).toBe(true);
  await settled(...pages);
  const carried = (await read(player.page, 'prone')) as any;
  expect(carried.instances).toMatchObject([{ carrier: 'item', removable: false }]);
  const bare = (data: any) =>
    JSON.parse(JSON.stringify(data), (key, value) => (key === 'uuid' ? undefined : value));
  expect(bare(carried.data)).toEqual(bare(palette13.data));
  expect(await changes(player.page)).toEqual([line('applied', 'prone', true, 'manual', WORLD.gm)]);

  // Le socle ne retire pas l'effet d'un objet, même à qui le demande.
  expect(await call('remove')).toEqual({ ok: false, refused: 'item' });
  await gm.page.evaluate(
    ({ character, itemId }) => game.actors.getName(character).items.get(itemId).delete(),
    { ...names, itemId },
  );
  await expect.poll(async () => (await read(player.page, 'prone')).active).toBe(false);
  await settled(...pages);
  expect(await changes(player.page)).toEqual([line('removed', 'prone', false, 'manual', WORLD.gm)]);
});

test('Braced se pose par la palette du jeton', async ({ gm, player }) => {
  const palette = await openPalette(player.page);
  await palette('braced');
  await expect
    .poll(async () => (await read(gm.page, 'braced')) as any)
    .toMatchObject({
      active: true,
      data: { grants: [{ id: 'state:braced', kind: 'disadvantage', attack: true }] },
      messages: 0,
    });
});

test('valeurs, niveaux, immunité et annulation par l’API', async ({ gm, player }) => {
  for (const { page } of [gm, player]) await listen(page);
  const result = await player.page.evaluate(async ({ id, character, ally }) => {
    const { states } = game.modules.get(id).api;
    const actor = game.actors.getName(character);
    const origin = game.actors.getName(ally).uuid;
    const label = (status: string) => states.get(actor, status).instances.map((i: any) => i.label);

    const afflicted = await states.apply(actor, 'afflicted', {
      value: { formula: '1d4', damageType: 'vital' },
      origin,
      duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
    });
    await states.apply(actor, 'afflicted', { value: { formula: '2', damageType: 'energy' } });
    const str = () => actor.system.attributes.str.bonus as number;
    await states.apply(actor, 'enhanced', { value: { attribute: 'str', amount: 2 } });
    const enhanced = [str(), states.get(actor, 'enhanced').instances[0].value];
    const without = await states.apply(actor, 'enhanced');

    // Le nom suit le drapeau.
    const effect = fromUuidSync(afflicted.change.after.effect);
    await effect.setFlag(id, 'value', { formula: '3d6', damageType: 'vital' });
    const renamed = label('afflicted');

    await states.apply(actor, 'exhausted', { levels: 2 });
    const penalty = () => actor.flags[id].rolls.map((roll: any) => [roll.id, roll.value]);
    const two = penalty();
    const less = await states.remove(actor, 'exhausted', { levels: 1 });
    const one = penalty();
    await states.restore(less.change.undo);
    const again = penalty();

    const removed = await states.remove(actor, 'afflicted');
    const restored = await states.restore(removed.change.undo);
    // Une seconde annulation ne fait rien.
    await states.restore(removed.change.undo);

    await actor.update({ 'system.immunities.condition.stunned': true });
    return {
      instance: { ...afflicted.change.after, effect: null },
      description: effect.description,
      enhanced,
      without,
      renamed,
      levels: [two, one, again],
      restored: restored.change.after.value,
      after: states.get(actor, 'afflicted').instances.length,
      immune: await states.apply(actor, 'stunned'),
      absent: await states.remove(actor, 'slowed'),
    };
  }, names);

  expect(result).toMatchObject({
    instance: {
      label: 'Afflicted [1d4 vital]',
      value: { formula: '1d4', damageType: 'vital' },
      origin: { name: WORLD.ally },
      duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      active: true,
    },
    enhanced: [2, { attribute: 'str', amount: 2 }],
    without: { ok: false, refused: 'invalid' },
    renamed: ['Afflicted [3d6 vital]', 'Afflicted [2 energy]'],
    levels: [[['state:exhausted', 2]], [['state:exhausted', 1]], [['state:exhausted', 2]]],
    after: 1,
    immune: { ok: false, refused: 'immune' },
    absent: { ok: false, refused: 'absent' },
  });
  expect(result.description).not.toContain('CES.');
  await settled(player.page, gm.page);
  // Chez le MJ, les mêmes annonces que chez le joueur, dans le même ordre.
  const mine = await changes(player.page);
  expect(mine).toContain(line('level', 'exhausted', true, 'manual', WORLD.player));
  expect(mine).toContain(line('value', 'afflicted', true, 'manual', WORLD.player));
  expect(await changes(gm.page)).toEqual(mine);
  expect(await gm.page.evaluate(() => game.messages.size)).toBe(0);
});

test('sans droit sur le personnage, le MJ actif écrit ; un jeton non lié a ses propres états', async ({
  gm,
  player,
}) => {
  for (const { page } of [gm, player]) await listen(page);
  const uuid = await gm.page.evaluate(async ({ adversary }) => {
    const actor = game.actors.getName(adversary);
    const [token] = await game.scenes.active.createEmbeddedDocuments('Token', [
      { name: 'Jeton non lié', actorId: actor.id, actorLink: false, x: 300, y: 300 },
    ]);
    return token.actor.uuid as string;
  }, WORLD);
  await expect.poll(() => player.page.evaluate((uuid) => !!fromUuidSync(uuid), uuid)).toBe(true);

  const applied = await player.page.evaluate(
    async ({ id, uuid }) => {
      const { states } = game.modules.get(id).api;
      return [
        fromUuidSync(uuid).isOwner,
        await states.apply(uuid, 'slowed', { reason: { rule: 'banc', label: 'Essai' } }),
        states.has(uuid, 'slowed'),
      ];
    },
    { ...names, uuid },
  );
  expect(applied).toMatchObject([
    false,
    { ok: true, change: { actor: uuid, status: 'slowed', change: 'applied' } },
    true,
  ]);
  const { gmId, base } = await gm.page.evaluate(
    ({ id, adversary }) => ({
      gmId: game.user.id as string,
      base: game.modules
        .get(id)
        .api.states.has(game.actors.getName(adversary), 'slowed') as boolean,
    }),
    names,
  );
  expect(base).toBe(false);
  expect(applied[1].change.user).toBe(gmId);

  // L'état posé sur l'acteur de base se retrouve sur son jeton : annoncé pour les deux.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('prone'),
    WORLD.adversary,
  );
  await settled(gm.page, player.page);
  const heard = await player.page.evaluate(
    (uuid) =>
      (globalThis as any).__changes
        .splice(0)
        .map((change: any) => [change.actor === uuid, change.status, change.reason.rule]),
    uuid,
  );
  expect(heard).toEqual([
    [true, 'slowed', 'banc'],
    [false, 'prone', 'manual'],
    [true, 'prone', 'manual'],
  ]);
});

test('un jeton préparé avant d’être enregistré ne gêne ni les suppressions de jetons ni les annonces', async ({
  gm,
}) => {
  await listen(gm.page);
  const seen = gm.erreurs.length;
  const unsaved = await gm.page.evaluate(async ({ adversary }) => {
    const actor = game.actors.getName(adversary);
    // Comme à l'aperçu d'un jeton qu'on dépose : son acteur est préparé, mais rien ne l'enregistre.
    const preview = await actor.getTokenDocument(
      { actorLink: false, x: 300, y: 300 },
      { parent: game.scenes.active },
    );
    const synthetic = preview.actor;
    const [token] = await game.scenes.active.createEmbeddedDocuments('Token', [
      { name: 'Jeton à supprimer', actorId: actor.id, actorLink: false, x: 500, y: 500 },
    ]);
    await token.delete();
    return !!synthetic.id;
  }, WORLD);
  expect(unsaved).toBe(true);
  await settled(gm.page);
  // Foundry rapporte l'erreur d'une écoute sans nommer le module : toute erreur de console compte ici.
  expect(gm.erreurs.slice(seen)).toEqual([]);

  // Une fois enregistré, le jeton non lié annonce ses changements.
  const uuid = await gm.page.evaluate(async ({ adversary }) => {
    const actor = game.actors.getName(adversary);
    const [token] = await game.scenes.active.createEmbeddedDocuments('Token', [
      { name: 'Jeton non lié', actorId: actor.id, actorLink: false, x: 300, y: 300 },
    ]);
    await token.actor.toggleStatusEffect('prone');
    return token.actor.uuid as string;
  }, WORLD);
  await settled(gm.page);
  const heard = await gm.page.evaluate(() =>
    (globalThis as any).__changes
      .splice(0)
      .map((change: any) => [change.actor, change.status, change.change]),
  );
  expect(heard).toEqual([[uuid, 'prone', 'applied']]);
});

test('règle `speed.net` en auto : la vitesse nette est dans la vitesse du système, en mémoire', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  const rate = (page: Page) =>
    page.evaluate(({ character }) => {
      const actor = game.actors.getName(character);
      const { walk, fly } = actor.system.movement;
      return [walk.rate.value, fly.rate.value, actor._source.system.movement.fly.rate.override];
    }, WORLD);
  await gm.page.evaluate(async ({ character }) => {
    const actor = game.actors.getName(character);
    await actor.update({ 'system.movement.fly.rate.override': 40 });
    await actor.toggleStatusEffect('slowed');
  }, WORLD);
  await settled(...pages);
  for (const page of pages) expect(await rate(page)).toEqual([25, 40, 40]);

  await gm.page.evaluate(
    (id) =>
      game.settings.set(id, 'automation', { default: 'manual', rules: { 'speed.net': 'auto' } }),
    MODULE_ID,
  );
  for (const page of pages) await expect.poll(() => rate(page)).toEqual([13, 20, 40]);

  // Une préparation de plus, sans relecture des données, ne divise pas deux fois.
  await gm.page.evaluate(({ character }) => game.actors.getName(character).prepareData(), WORLD);
  expect(await rate(gm.page)).toEqual([13, 20, 40]);

  // Un bonus compte avant la moitié ; Restrained annule tout.
  await gm.page.evaluate(async ({ character }) => {
    const actor = game.actors.getName(character);
    await actor.createEmbeddedDocuments('ActiveEffect', [
      {
        name: 'Bonus',
        changes: [{ key: 'system.movement.walk.rate.bonus', mode: 2, value: '10' }],
      },
    ]);
  }, WORLD);
  for (const page of pages) await expect.poll(() => rate(page)).toEqual([18, 20, 40]);
  await gm.page.evaluate(
    ({ character }) => game.actors.getName(character).toggleStatusEffect('restrained'),
    WORLD,
  );
  for (const page of pages) await expect.poll(() => rate(page)).toEqual([0, 0, 40]);
});

test('les effets posés par cosmere-advanced-cards passent au format du socle', async ({ gm }) => {
  await gm.page.evaluate(async ({ id, character }) => {
    const effect = (name: string, status: string, flags: object) => ({
      _id: foundry.utils.randomID(),
      name,
      statuses: [status],
      flags: { 'cosmere-advanced-cards': flags },
    });
    await game.actors
      .getName(character)
      .createEmbeddedDocuments('ActiveEffect', [
        effect('Sans montant', 'afflicted', { value: { formula: '1d6', damageType: 'vital' } }),
        effect('Braced', 'braced', { braced: true }),
      ]);
    await game.settings.set(id, 'formatVersion', 0);
  }, names);
  await reload(gm.page);
  const flags = () =>
    gm.page.evaluate(
      ({ id, character }) =>
        // Par état : les identifiants sont tirés au hasard, et leur ordre avec eux.
        Object.fromEntries(
          game.actors
            .getName(character)
            .effects.map((effect: any) => [
              [...effect.statuses][0],
              [
                effect.flags[id]?.value ?? null,
                Object.keys(effect.flags['cosmere-advanced-cards'] ?? {}),
              ],
            ]),
        ),
      names,
    );
  await expect.poll(flags).toEqual({
    afflicted: [{ formula: '1d6', damageType: 'vital' }, []],
    braced: [null, []],
  });
  expect(((await read(gm.page, 'braced')) as any).data.grants).toHaveLength(1);
});
