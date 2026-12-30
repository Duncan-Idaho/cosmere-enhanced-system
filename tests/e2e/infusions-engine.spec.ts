// Le moteur des infusions (docs/api.md, § 11) : l'usage réel d'une action par un joueur, l'accord, les points, les droits.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { attendrePret, type SessionBanc } from './kit/foundry.mjs';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };
const INVESTED = 5;

const consumption = [
  {
    type: 'resource',
    resource: 'inv',
    value: { min: 1, max: 3, actual: 1 },
    matchDocument: {
      steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
    },
  },
];
const cost = { type: 'act', value: 1 };
const flags = {
  [MODULE_ID]: {
    action: {
      infuses: { surge: 'grv', into: ['self', 'character'], more: 1, upkeep: { every: 1 } },
    },
  },
};
const PLAIN = {
  name: 'Lier (essai)',
  type: 'action',
  system: { id: 'essai-lier', activation: { type: 'utility', cost, consumption } },
  flags,
};
const TESTED = {
  name: 'Lier avec test (essai)',
  type: 'action',
  system: {
    id: 'essai-lier-test',
    activation: { type: 'skill_test', skill: 'ath', cost, consumption },
  },
  flags,
};

/** Elle ralentit la cible, tant que l'infusion dure. */
const SLOWING = {
  ...PLAIN,
  name: 'Alourdir (essai)',
  system: { ...PLAIN.system, id: 'essai-alourdir' },
  effects: [
    {
      _id: 'essaialourdir000',
      name: 'Alourdi',
      transfer: false,
      statuses: ['slowed'],
      flags: { [MODULE_ID]: { apply: { target: 'targets', on: 'infuse' } } },
    },
  ],
};

/** Le personnage du joueur a 5 d'investiture et les deux actions ; la règle est réglée. */
async function prepare(gm: Page, mode: 'manual' | 'auto', ...pages: Page[]) {
  await gm.evaluate(
    async ({ id, character, mode, invested, items }) => {
      await game.settings.set(id, 'automation', {
        default: 'manual',
        rules: { 'infusion.place': mode },
      });
      const actor = game.actors.getName(character);
      await actor.update({
        'system.resources.inv': { value: invested, max: { override: invested, useOverride: true } },
      });
      await actor.createEmbeddedDocuments('Item', items);
    },
    { ...names, mode, invested: INVESTED, items: [PLAIN, TESTED, SLOWING] },
  );
  await settled(gm, ...pages);
  for (const page of [gm, ...pages]) await listen(page);
}

/** Relève dans cette page les annonces d'infusion et de règle. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    for (const [name, hook] of g.__heard?.hooks ?? []) Hooks.off(name, hook);
    const heard: any = { changes: [], rules: [], requests: [] };
    heard.hooks = [
      [
        `${id}.infusionChange`,
        Hooks.on(`${id}.infusionChange`, (change: any) =>
          heard.changes.push(`${change.change} ${change.delta}`),
        ),
      ],
      [
        `${id}.rule`,
        Hooks.on(`${id}.rule`, (event: any) => {
          heard.rules.push(`${event.phase} ${event.rule}`);
          heard.requests.push(event.request);
        }),
      ],
    ];
    g.__heard = heard;
  }, MODULE_ID);

const changes = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as any).__heard.changes);
const rules = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as any).__heard.rules);
const lastRequest = (page: Page): Promise<any> =>
  page.evaluate(() => (globalThis as any).__heard.requests.at(-1));

const invested = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.inv.value as number,
    WORLD.character,
  );

/** Les infusions du personnage, telles que cette page les lit. */
const made = (page: Page, name = WORLD.character) =>
  page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map((infusion: any) => ({
          target: infusion.target,
          points: infusion.points,
          carrier: infusion.carrier.name,
          name: fromUuidSync(infusion.effect).name,
        })),
    { id: MODULE_ID, name },
  );

/** Un appel de `ces.infusions` depuis cette page ; `id` : la première infusion du personnage. */
const call = (page: Page, method: string, ...args: unknown[]): Promise<any> =>
  page.evaluate(
    async ({ id, character, method, args }) => {
      const { infusions } = game.modules.get(id).api;
      const first = () => infusions.by(game.actors.getName(character))[0]?.id;
      const uuid = (value: any): any =>
        typeof value === 'string' && value.startsWith('@')
          ? value === '@first'
            ? first()
            : game.actors.getName(value.slice(1)).uuid
          : value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, uuid(each)]))
            : value;
      const result = await infusions[method](...args.map(uuid));
      return result.ok ? { ok: true, delta: result.change.delta } : result;
    },
    { ...names, method, args },
  );

const run = (page: Page, request: object) =>
  page.evaluate(
    async ({ id, request }) =>
      ((await game.modules.get(id).api.rules.run(request))?.phase as string) ?? null,
    { id: MODULE_ID, request },
  );

const target = (page: Page, ...wanted: string[]) =>
  page.evaluate((wanted) => {
    // Dans l'ordre voulu : la première cible porte les points.
    const tokens = wanted.map((name) =>
      canvas.tokens.placeables.find((token: any) => token.name === name),
    );
    for (const token of canvas.tokens.placeables) token.setTarget(false, { releaseOthers: false });
    for (const token of tokens) token.setTarget(true, { releaseOthers: false });
  }, wanted);

/** Le clic d'usage sur la fiche, puis les fenêtres du système, avec ce montant d'investiture. */
async function use(page: Page, gm: Page, item: string, amount: number) {
  const messages = () => gm.evaluate(() => game.messages.size as number);
  const before = await messages();
  const { sheetId, uuid } = await page.evaluate(
    async ({ name, item }) => {
      const actor = game.actors.getName(name);
      await actor.sheet.render(true);
      return { sheetId: actor.sheet.id as string, uuid: actor.items.getName(item).uuid as string };
    },
    { name: WORLD.character, item },
  );
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
  const consume = page.locator('.item-consume');
  const roll = page.locator(
    '.roll-configuration, dialog.application:not(.item-consume, .ces-recover)',
  );
  await expect
    .poll(
      async () => {
        if (await consume.count()) {
          await consume.locator('input[type="number"]').fill(String(amount));
          await consume.locator('input[type="number"]').blur();
          await consume.locator('[data-action="continue"]').click();
          await expect(consume).toHaveCount(0);
        } else if (await roll.count()) {
          await roll
            .last()
            .locator('button[type="submit"], button[data-action="submit"], button.default')
            .first()
            .click();
          await expect(roll).toHaveCount(0);
        }
        return messages();
      },
      { timeout: 30_000 },
    )
    .toBe(before + 1);
}

/** Dans l'onglet des effets de la fiche ouverte : le bouton d'une infusion, puis la fenêtre des points. */
async function pointsWindow(page: Page, label: RegExp, points: number | null) {
  const sheet = page.locator('.application.sheet.actor').last();
  await sheet.locator('nav [data-tab="effects"]').first().click();
  await sheet.locator('.ces-infusion').getByRole('button', { name: label }).first().click();
  const dialog = page.locator('dialog.application', { has: page.locator('[name="points"]') });
  const all = dialog.locator('[name="all"]');
  await expect(all).toBeChecked();
  if (points !== null) {
    await dialog.locator('[name="points"]').fill(String(points));
    await expect(all).not.toBeChecked();
  }
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
}

/** Le bouton « Réinfuser » d'une infusion, puis la fenêtre ; `null` : hors de portée, elle ne se laisse pas saisir. */
async function reinfuseWindow(page: Page, points: number | null) {
  const sheet = page.locator('.application.sheet.actor').last();
  await sheet.locator('nav [data-tab="effects"]').first().click();
  await sheet
    .locator('.ces-infusion')
    .getByRole('button', { name: /reinfuse|réinfuser/i })
    .first()
    .click();
  const dialog = page.locator('.ces-reinfuse');
  const input = dialog.locator('input[type="number"]');
  await expect(input).toHaveValue(points === null ? '0' : '1');
  if (points === null) await expect(input).toBeDisabled();
  else await input.fill(String(points));
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
}

const inReach = (gm: Page, value: boolean) =>
  gm.evaluate(([id, value]) => game.settings.set(id, 'infusionsInReach', value), [
    MODULE_ID,
    value,
  ] as const);

test('en auto, un joueur infuse un adversaire, réinfuse et reprend depuis sa fiche, sans clic du MJ', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'auto', player.page);
  await target(player.page, WORLD.adversary, WORLD.ally);
  await use(player.page, gm.page, PLAIN.name, 2);
  // La cible en plus est liée à la première, sans points.
  const linked = { target: 'character', points: null, carrier: WORLD.ally, name: PLAIN.name };
  const first = (points: number) => ({
    target: 'character',
    points,
    carrier: WORLD.adversary,
    name: `${PLAIN.name} [${points}]`,
  });
  for (const page of [gm.page, player.page]) {
    await expect.poll(() => made(page)).toEqual([first(2), linked]);
    await expect.poll(() => invested(page)).toBe(INVESTED - 2);
  }

  // À 25 pieds : ni réinfuser ni reprendre, le défaut du réglage. Le MJ l'assouplit ensuite.
  await reinfuseWindow(player.page, null);
  await inReach(gm.page, false);
  const cards = () => gm.page.evaluate(() => game.messages.size as number);
  const before = await cards();
  await reinfuseWindow(player.page, 1);
  // L'action manque à la fiche : elle sert quand même, et rien n'y est ajouté.
  await expect.poll(cards).toBe(before + 1);
  expect(
    await gm.page.evaluate(
      (name) =>
        game.actors.getName(name).items.some((item: any) => item.system.id === 'ces-reinfuse'),
      WORLD.character,
    ),
  ).toBe(false);
  await expect.poll(() => made(player.page)).toEqual([first(3), linked]);
  await expect.poll(() => invested(player.page)).toBe(INVESTED - 3);

  await pointsWindow(player.page, /reclaim|reprendre/i, 1);
  await expect.poll(() => made(player.page)).toEqual([first(2), linked]);
  await expect.poll(() => invested(player.page)).toBe(INVESTED - 2);

  // Tout reprendre finit l'infusion, et celle qui en dépend.
  await pointsWindow(player.page, /reclaim|reprendre/i, null);
  await expect.poll(() => made(player.page)).toEqual([]);
  await expect.poll(() => invested(player.page)).toBe(INVESTED);
  await settled(player.page, gm.page);
  const left = (page: Page) =>
    page.evaluate(
      ({ adversary, ally }) =>
        [adversary, ally].map((name) => game.actors.getName(name).effects.size as number),
      names,
    );
  await expect.poll(() => left(gm.page)).toEqual([0, 0]);
  // Les mêmes annonces chez tous.
  for (const page of [gm.page, player.page]) {
    await expect
      .poll(() => changes(page))
      .toEqual(['infused 2', 'infused 0', 'points 1', 'points -1', 'ended -2', 'ended 0']);
  }
});

test('une action de reprise ouvre la fenêtre : distances, place qui reste, et refus hors de portée par défaut', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await inReach(gm.page, false);
  const RECLAIM = {
    name: 'Reprendre (essai)',
    type: 'action',
    system: { id: 'essai-reprendre', activation: { type: 'utility', cost: { type: 'fre' } } },
    flags: { [MODULE_ID]: { action: { recovers: true } } },
  };
  const spend = (value: number) =>
    gm.page.evaluate(
      ([name, value]) => game.actors.getName(name).update({ 'system.resources.inv.value': value }),
      [WORLD.character, value] as const,
    );
  await gm.page.evaluate(
    ([name, item]) => game.actors.getName(name).createEmbeddedDocuments('Item', [item]),
    [WORLD.character, RECLAIM] as const,
  );
  const far = `@${WORLD.adversary}`;
  const add = (points: number, into: unknown) =>
    call(gm.page, 'infuse', `@${WORLD.character}`, { surge: 'grv', points, into });
  const window = player.page.locator('dialog.ces-recover, .application.ces-recover');
  const row = (index: number) => window.locator('.form-group[data-infusion]').nth(index);

  // Rien d'infusé : le système seul.
  await use(player.page, gm.page, RECLAIM.name, 0);
  await settled(player.page, gm.page);
  await expect(window).toHaveCount(0);

  await add(2, far);
  await add(3, { location: 'la porte' });
  await add(1, { create: { name: 'Gant', on: `@${WORLD.character}` } });
  await spend(INVESTED - 1);
  await expect.poll(async () => (await made(player.page)).length).toBe(3);
  await use(player.page, gm.page, RECLAIM.name, 0);
  await expect(row(0)).toContainText(/\d+ (ft, out of range|pieds, hors de portée)/);
  await expect(row(1)).toContainText(/unknown distance|distance inconnue/);
  await expect(row(2)).toContainText(/\(0 (ft|pieds)\)/);
  await expect(row(1).locator('[name="all"]')).not.toBeChecked();
  // À 4 sur 5 : un point au plus, le reste demeure dans l'infusion, même hors de portée.
  await row(0).locator('[name="all"]').check();
  await expect(row(0).locator('[name="points"]')).toHaveValue('1');
  await window.locator('button[data-action="ok"]').click();
  await expect.poll(() => invested(gm.page)).toBe(INVESTED);
  const left = async () => (await made(player.page)).map(({ points }: any) => points);
  await expect.poll(left).toEqual([1, 3, 1]);
  // Plein : rien n'est repris.
  expect(await call(player.page, 'recover', '@first')).toEqual({ ok: false, refused: 'full' });

  // Le réglage par défaut : hors de portée, cela se voit et ne se prend pas.
  await inReach(gm.page, true);
  await spend(0);
  await settled(player.page, gm.page);
  await use(player.page, gm.page, RECLAIM.name, 0);
  await expect(row(0)).toContainText(/out of range|hors de portée/);
  await expect(row(0).locator('[name="points"]')).toBeDisabled();
  await row(1).locator('[name="points"]').fill('2');
  await row(2).locator('[name="all"]').check();
  await window.locator('button[data-action="ok"]').click();
  await expect.poll(left).toEqual([1, 1]);
  await expect.poll(() => invested(gm.page)).toBe(3);
});

test('en manuel, la pose sur le personnage d’un autre attend l’accord du MJ, une seule fois', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await target(player.page, WORLD.adversary);
  await use(player.page, gm.page, PLAIN.name, 2);
  await expect.poll(() => rules(player.page)).toEqual(['due infusion.place']);
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 2);
  expect(await made(gm.page)).toEqual([]);

  // Le joueur ne possède pas la cible : ni accepter, ni refuser.
  const request = await lastRequest(player.page);
  expect(await run(player.page, request)).toBeNull();
  expect(await call(player.page, 'refuse', request)).toEqual({ ok: false, refused: 'noRight' });
  expect(await made(gm.page)).toEqual([]);

  expect(await run(gm.page, request)).toBe('done');
  expect(await run(gm.page, request)).toBeNull();
  expect(await call(gm.page, 'refuse', request)).toEqual({ ok: false, refused: 'settled' });
  await expect
    .poll(async () => (await made(player.page)).map(({ points }: any) => points))
    .toEqual([2]);
  expect(await invested(gm.page)).toBe(INVESTED - 2);

  // Sur son propre personnage : tout de suite.
  await target(player.page, WORLD.ally);
  await use(player.page, gm.page, PLAIN.name, 1);
  await expect.poll(async () => (await made(player.page)).length).toBe(2);
  expect(await rules(player.page)).toEqual(['due infusion.place', 'done infusion.place']);
});

test('ce que l’infusion fait est dans son unique effet : le retirer la finit, un lieu ne fait rien à l’auteur', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'auto', player.page);
  const slowed = (page: Page) =>
    page.evaluate(
      ({ id, adversary, character }) =>
        [adversary, character].map(
          (name) =>
            game.modules.get(id).api.states.has(game.actors.getName(name), 'slowed') as boolean,
        ),
      names,
    );
  await target(player.page, WORLD.adversary);
  await use(player.page, gm.page, SLOWING.name, 2);
  for (const page of [gm.page, player.page]) {
    await expect.poll(() => slowed(page)).toEqual([true, false]);
    expect(await made(page)).toMatchObject([{ points: 2, name: `${SLOWING.name} [2]` }]);
  }
  // Une seule règle s'en charge : l'usage ne pose pas l'effet à part.
  expect(await rules(gm.page)).toEqual(['done infusion.place']);

  expect((await call(player.page, 'move', '@first', { location: 'le sol' })).ok).toBe(true);
  await expect.poll(() => slowed(gm.page)).toEqual([false, false]);
  expect((await call(player.page, 'move', '@first', `@${WORLD.adversary}`)).ok).toBe(true);
  await expect.poll(() => slowed(gm.page)).toEqual([true, false]);

  await gm.page.evaluate(
    ({ id, adversary }) =>
      game.modules.get(id).api.states.remove(game.actors.getName(adversary), 'slowed'),
    names,
  );
  await expect.poll(() => made(player.page)).toEqual([]);
  await expect.poll(async () => (await changes(player.page)).at(-1)).toBe('ended -2');

  // Immunisée, la cible refuse la pose : l'investiture revient.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.immunities.condition.slowed': true }),
    WORLD.adversary,
  );
  const before = await invested(gm.page);
  await use(player.page, gm.page, SLOWING.name, 2);
  await expect.poll(async () => (await changes(player.page)).at(-1)).toBe('refused -2');
  await expect.poll(() => invested(gm.page)).toBe(before);
  expect(await made(gm.page)).toEqual([]);
});

test('un test n’est jamais posé d’office ; raté, l’investiture est rendue une seule fois', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'auto', player.page);
  await target(player.page, WORLD.adversary);
  await use(player.page, gm.page, TESTED.name, 3);
  await expect.poll(() => rules(player.page)).toEqual(['due infusion.place']);
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 3);
  const request = await lastRequest(player.page);
  expect(await call(gm.page, 'refuse', request)).toEqual({ ok: true, delta: -3 });
  await expect.poll(() => invested(player.page)).toBe(INVESTED);
  expect(await call(gm.page, 'refuse', request)).toEqual({ ok: false, refused: 'settled' });
  expect(await run(gm.page, request)).toBeNull();
  expect(await invested(gm.page)).toBe(INVESTED);
  for (const page of [gm.page, player.page]) {
    await expect.poll(() => changes(page)).toEqual(['refused -3']);
  }
});

test('un objet simple porte l’infusion et part avec elle ; déplacée, elle garde ses points', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  const loot = () =>
    gm.page.evaluate(
      (name) =>
        game.actors
          .getName(name)
          .items.filter((item: any) => item.type === 'loot')
          .map((item: any) => item.name as string),
      WORLD.adversary,
    );
  const infuse = (into: unknown) =>
    call(player.page, 'infuse', `@${WORLD.character}`, { surge: 'grv', points: 3, into });
  const boot = { create: { name: 'Botte du garde', on: `@${WORLD.adversary}` } };
  expect(await infuse(boot)).toEqual({ ok: true, delta: 3 });
  await expect.poll(loot).toEqual(['Botte du garde']);
  await expect.poll(() => made(player.page)).toMatchObject([{ target: 'item', points: 3 }]);

  // L'objet créé pour elle ne reste pas derrière.
  expect(await call(player.page, 'move', '@first', { location: 'la porte' })).toEqual({
    ok: true,
    delta: 0,
  });
  await expect.poll(loot).toEqual([]);
  await expect
    .poll(() => made(player.page))
    .toMatchObject([{ target: 'location', points: 3, carrier: WORLD.character }]);

  expect((await call(player.page, 'move', '@first', boot)).ok).toBe(true);
  await expect.poll(loot).toEqual(['Botte du garde']);
  // Drainée par qui possède le porteur, puis finie à 0 : l'objet part avec elle.
  expect(await call(gm.page, 'drain', '@first', 1)).toEqual({ ok: true, delta: -1 });
  await expect.poll(() => made(player.page)).toMatchObject([{ points: 2 }]);
  expect(await call(gm.page, 'drain', '@first', 9)).toEqual({ ok: true, delta: -2 });
  await expect.poll(loot).toEqual([]);
  await expect.poll(() => made(player.page)).toEqual([]);
  // Rien n'est payé ni crédité par la pose directe et le drain.
  expect(await invested(gm.page)).toBe(INVESTED);
});

test('la copie d’un objet infusé a son identifiant ; un échange garde celui d’origine', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  const ids = () =>
    player.page.evaluate(
      ({ id, character }) =>
        game.modules
          .get(id)
          .api.infusions.by(game.actors.getName(character))
          .map((infusion: any) => [infusion.id, infusion.carrier.uuid.split('.')[1]] as string[]),
      names,
    );
  const transfer = (copyOnly: boolean) =>
    gm.page.evaluate(
      async ({ from, to, copyOnly }) => {
        const [giver, taker] = [from, to].map((name) => game.actors.getName(name));
        const item = giver.items.getName('Épée d’essai');
        const data = item.toObject();
        if (!copyOnly) await item.delete();
        await taker.createEmbeddedDocuments('Item', [data]);
        return taker.id as string;
      },
      { from: WORLD.adversary, to: WORLD.ally, copyOnly },
    );
  await gm.page.evaluate(async ({ id, adversary, character }) => {
    const [sword] = await game.actors
      .getName(adversary)
      .createEmbeddedDocuments('Item', [{ name: 'Épée d’essai', type: 'weapon' }]);
    await game.modules.get(id).api.infusions.infuse(game.actors.getName(character), {
      surge: 'grv',
      points: 2,
      into: sword,
    });
  }, names);
  await expect.poll(async () => (await ids()).length).toBe(1);
  const [[original]] = (await ids()) as [string[]];

  const ally = await transfer(true);
  await expect.poll(async () => (await ids()).length).toBe(2);
  const [, copy] = (await ids()) as string[][];
  expect(copy![0]).not.toBe(original);
  expect(copy![1]).toBe(ally);

  // L'échange : l'original part, puis arrive ailleurs ; ni fin ni nouvelle infusion annoncée.
  const before = await changes(player.page);
  await transfer(false);
  await expect
    .poll(async () =>
      ((await ids()) as string[][]).filter(([id]) => id === original).map(([, actor]) => actor),
    )
    .toEqual([ally]);
  await player.page.waitForFunction(
    (since) => Date.now() - since > 2000,
    await player.page.evaluate(() => Date.now()),
  );
  expect(await changes(player.page)).toEqual(before);

  // Supprimé pour de bon, l'infusion finit.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).deleteEmbeddedDocuments('Item', [], { deleteAll: true }),
    WORLD.ally,
  );
  await expect.poll(ids).toEqual([]);
  await expect
    .poll(async () => (await changes(player.page)).slice(before.length))
    .toEqual(['ended -2', 'ended -2']);
});

test('le MJ vérifie qui demande, même quand la demande lui est envoyée à la main', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'auto', player.page);
  expect(
    await call(player.page, 'infuse', `@${WORLD.adversary}`, {
      surge: 'grv',
      points: 3,
      into: `@${WORLD.ally}`,
    }),
  ).toEqual({ ok: false, refused: 'noRight' });
  const forged = await player.page.evaluate(({ id, adversary, ally }) => {
    const [author, into] = [adversary, ally].map((name) => game.actors.getName(name).uuid);
    return game.users.activeGM.query(
      `${id}.infusions`,
      {
        type: 'infuse',
        author,
        user: game.users.activeGM.id,
        options: { surge: 'grv', points: 3, into },
      },
      { timeout: 10_000 },
    );
  }, names);
  expect(forged).toEqual({ ok: false, refused: 'noRight' });
  expect(await made(gm.page, WORLD.adversary)).toEqual([]);
});

test('un auteur au jeton non lié infuse et reprend ; disparu, il laisse son infusion sans auteur', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'auto', player.page);
  const result = await gm.page.evaluate(async ({ id, adversary, character }) => {
    const { infusions } = game.modules.get(id).api;
    const base = game.actors.getName(adversary);
    const [token] = await canvas.scene.createEmbeddedDocuments('Token', [
      { name: 'Radiant non lié', actorId: base.id, actorLink: false, x: 300, y: 300 },
    ]);
    const author = token.actor;
    await author.update({
      'system.resources.inv': { value: 4, max: { override: 4, useOverride: true } },
    });
    const into = game.actors.getName(character);
    const posed = await infusions.infuse(author, { surge: 'grv', points: 2, into });
    const infusion = posed.change.after;
    // La dépense du système se guette par cette annonce, aussi pour un jeton non lié.
    let heard = false;
    Hooks.once('updateActor', (updated: any) => (heard = updated.uuid === author.uuid));
    await infusions.reinfuse(infusion.id, 1);
    const seen = [
      infusions.by(author).map(({ points }: any) => points),
      infusions.by(base).length,
      author.system.resources.inv.value,
      heard,
    ];
    await token.delete();
    return { seen, id: infusion.id as string };
  }, names);
  expect(result.seen).toEqual([[3], 0, 3, true]);
  const orphan = () =>
    player.page.evaluate(
      ({ module, id }) => {
        const { infusions } = game.modules.get(module).api;
        const found = infusions.get(id);
        return found && [found.points, found.orphan?.name ?? null];
      },
      { module: MODULE_ID, id: result.id },
    );
  await expect.poll(orphan).toEqual([3, expect.any(String)]);
});

test('sans MJ, un joueur n’infuse que ses propres personnages, et en est averti', async ({
  gm,
  player,
}: {
  gm: SessionBanc;
  player: SessionBanc;
}) => {
  await prepare(gm.page, 'auto', player.page);
  const url = gm.page.url();
  await gm.page.goto('about:blank');
  try {
    await expect
      .poll(() => player.page.evaluate(() => (game.users.activeGM?.name as string) ?? null))
      .toBeNull();
    const infuse = (into: string) =>
      call(player.page, 'infuse', `@${WORLD.character}`, { surge: 'grv', points: 1, into });
    expect(await infuse(`@${WORLD.ally}`)).toEqual({ ok: true, delta: 1 });
    expect(await infuse(`@${WORLD.adversary}`)).toEqual({ ok: false, refused: 'noGM' });
    await expect(player.page.locator('.notification.warning').last()).toBeVisible();

    // Par une action : l'investiture revient.
    await target(player.page, WORLD.adversary);
    await use(player.page, player.page, PLAIN.name, 2);
    await expect.poll(() => changes(player.page)).toEqual(['infused 1', 'refused -2']);
    await expect.poll(() => invested(player.page)).toBe(INVESTED);
    expect(await rules(player.page)).toEqual([]);

    // Finir, sans MJ : la liste se tient quand même.
    expect(await call(player.page, 'end', '@first')).toEqual({ ok: true, delta: -1 });
    await expect.poll(() => made(player.page)).toEqual([]);
  } finally {
    await gm.page.goto(url);
    await attendrePret(gm.page);
    await gm.page.waitForFunction(() => canvas.ready === true);
  }
});
