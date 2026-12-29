// Ce que Foundry et le système font, et sur quoi le format des infusions est bâti (docs/api.md, § 11). Comme
// dependencies.spec.ts, ces essais ne touchent pas à notre module : leurs données sont dans le drapeau `world.essai`.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { marquer } from './kit/foundry.mjs';
import { WORLD } from './world';

const INVESTED = 5;

/** Une action fictive à test, qui dépense de 1 à 3 d'investiture. */
const infuse = {
  name: 'Infuser (essai)',
  type: 'action',
  system: {
    id: 'essai-infuser',
    activation: {
      type: 'skill_test',
      skill: 'ath',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'inv',
          value: { min: 1, max: 3, actual: 1 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ],
    },
  },
};

const invest = (gm: Page) =>
  gm.evaluate(
    async ({ name, item, invested }) => {
      const actor = game.actors.getName(name);
      await actor.update({
        'system.resources.inv': { value: invested, max: { override: invested, useOverride: true } },
      });
      if (!actor.items.getName(item.name)) await actor.createEmbeddedDocuments('Item', [item]);
    },
    { name: WORLD.character, item: infuse, invested: INVESTED },
  );

const invested = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.inv.value as number,
    WORLD.character,
  );

type Mode = 'observe' | 'refund' | 'relaunch';

/** Écoute l'usage dans cette page, à la manière dont un module le ferait. */
const listen = (page: Page, mode: Mode) =>
  page.evaluate(
    ({ mode, name }) => {
      const g = globalThis as any;
      const seen = { pre: 0, used: [] as object[], relaunched: null as unknown };
      let relaunching = false;
      const pre = Hooks.on('cosmere-rpg.preUseItem', (item: any, options: any) => {
        seen.pre += 1;
        if (mode === 'observe') {
          // Une copie des options : l'écrire ne change rien à la dépense.
          options.shouldConsume = false;
          return true;
        }
        if (mode !== 'relaunch' || relaunching) return true;
        relaunching = true;
        void item
          .use({ ...options, shouldConsume: false })
          .then((result: unknown) => (seen.relaunched = result === null ? null : 'roll'))
          .finally(() => (relaunching = false));
        return false;
      });
      const used = Hooks.on('cosmere-rpg.useItem', (item: any, options: any) => {
        const actor = game.actors.getName(name);
        const spent = (options.consumeResponse ?? []).map((consumed: any) => ({
          resource: consumed.resource,
          amount: consumed.value.actual,
        }));
        seen.used.push({ spent, investedThen: actor.system.resources.inv.value });
        if (mode !== 'refund') return;
        // La dépense du système part après cette annonce, sans être attendue : rendre après elle.
        const refund = Hooks.on('updateActor', (updated: any, change: any) => {
          if (updated !== actor || change.system?.resources?.inv?.value === undefined) return;
          Hooks.off('updateActor', refund);
          const amount = spent.find((entry: any) => entry.resource === 'inv')?.amount ?? 0;
          void actor.update({
            'system.resources.inv.value': actor.system.resources.inv.value + amount,
          });
        });
      });
      g.__infusion = {
        seen,
        hooks: { 'cosmere-rpg.preUseItem': pre, 'cosmere-rpg.useItem': used },
      };
    },
    { mode, name: WORLD.character },
  );

const heard = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    for (const [hook, id] of Object.entries(g.__infusion?.hooks ?? {}))
      Hooks.off(hook, id as number);
    const seen = g.__infusion?.seen;
    delete g.__infusion;
    return seen as {
      pre: number;
      used: { spent: object[]; investedThen: number }[];
      relaunched: unknown;
    };
  });

/** Le clic d'usage sur la fiche, puis les fenêtres du système ; rend si la fenêtre de dépense s'est montrée. */
async function use(page: Page, gm: Page, amount: number | null) {
  const messages = () => gm.evaluate(() => game.messages.size as number);
  const before = await messages();
  const { sheetId, uuid } = await page.evaluate(
    async ({ name, item }) => {
      const actor = game.actors.getName(name);
      await actor.sheet.render(true);
      return { sheetId: actor.sheet.id as string, uuid: actor.items.getName(item).uuid as string };
    },
    { name: WORLD.character, item: infuse.name },
  );
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();

  const consume = page.locator('.item-consume');
  const roll = page.locator('.roll-configuration, dialog.application:not(.item-consume)');
  let asked = false;
  await expect
    .poll(
      async () => {
        if (await consume.count()) {
          asked = true;
          if (amount !== null) {
            await consume.locator('input[type="number"]').fill(String(amount));
            await consume.locator('input[type="number"]').blur();
          }
          await consume.locator('[data-action="continue"]').click();
          await expect(consume).toHaveCount(0);
        } else if (await roll.count()) {
          const open = roll.last();
          await open
            .locator('button[type="submit"], button[data-action="submit"], button.default')
            .first()
            .click();
          // Elle se ferme en s'animant : un second clic resterait bloqué sur elle.
          await expect(roll).toHaveCount(0);
        }
        return messages();
      },
      { timeout: 30_000 },
    )
    .toBe(before + 1);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), WORLD.character);
  await settled(page, gm);
  return asked;
}

test('payer à la pose : la dépense suit le jet, ne se coupe pas par les options, se rend ou s’évite en relançant', async ({
  gm,
  player,
}) => {
  for (const { page } of [gm, player]) {
    await invest(gm.page);
    await settled(gm.page, player.page);

    // Le crochet reçoit une copie : la fenêtre de dépense se montre, et l'investiture choisie part après le jet.
    await listen(page, 'observe');
    expect(await use(page, gm.page, 2)).toBe(true);
    await expect.poll(() => invested(gm.page)).toBe(INVESTED - 2);
    expect(await heard(page)).toEqual({
      pre: 1,
      // À l'annonce de l'usage, le montant est connu et la dépense n'est pas encore faite.
      used: [{ spent: [{ resource: 'inv', amount: 2 }], investedThen: INVESTED }],
      relaunched: null,
    });

    // Rendre : après la dépense du système.
    await invest(gm.page);
    await settled(gm.page, player.page);
    await listen(page, 'refund');
    expect(await use(page, gm.page, 3)).toBe(true);
    await settled(page, gm.page);
    await expect.poll(() => invested(gm.page)).toBe(INVESTED);
    expect((await heard(page)).used).toEqual([
      { spent: [{ resource: 'inv', amount: 3 }], investedThen: INVESTED },
    ]);

    // Annuler puis relancer sans dépense : plus de fenêtre, donc plus de montant.
    await listen(page, 'relaunch');
    expect(await use(page, gm.page, null)).toBe(false);
    expect(await invested(gm.page)).toBe(INVESTED);
    expect(await heard(page)).toEqual({
      pre: 2,
      used: [{ spent: [], investedThen: INVESTED }],
      relaunched: 'roll',
    });
  }
});

const points = (page: Page, uuids: string[]) =>
  page.evaluate(
    async (uuids) =>
      Promise.all(
        uuids.map(async (uuid) => {
          const sync = fromUuidSync(uuid) as any;
          const effect = (await (globalThis as any).fromUuid(uuid)) as any;
          return {
            sync: sync?.flags?.world?.essai?.points ?? null,
            points: effect?.flags?.world?.essai?.points ?? null,
            carrier: effect?.parent?.name ?? null,
            // 0 : aucun droit sur le porteur.
            permission: effect?.parent?.permission ?? null,
          };
        }),
      ),
    uuids,
  );

test('un joueur lit les points d’un effet posé sur un adversaire, jeton non lié et scène fermée compris', async ({
  gm,
  player,
  marque,
}) => {
  const uuids = await gm.page.evaluate(
    async ({ names, scene, token }) => {
      const adversary = game.actors.getName(names.adversary);
      const effect = { name: 'Infusion (essai)', flags: { world: { essai: { points: 3 } } } };
      const pose = async (actor: any) =>
        (await actor.createEmbeddedDocuments('ActiveEffect', [effect]))[0].uuid as string;
      // Une scène que personne n'a ouverte.
      const closed = await Scene.create(scene);
      const unlinked = { ...token, name: 'Non lié', actorId: adversary.id, actorLink: false };
      const [here] = await game.scenes.active.createEmbeddedDocuments('Token', [
        { ...unlinked, x: 1500, y: 900 },
      ]);
      const [there] = await closed.createEmbeddedDocuments('Token', [
        { ...unlinked, x: 100, y: 100 },
      ]);
      return [await pose(adversary), await pose(here.actor), await pose(there.actor)];
    },
    {
      names: WORLD,
      scene: marquer({ name: 'Scène fermée', navigation: false }, marque),
      token: marquer({}, marque),
    },
  );
  await settled(gm.page, player.page);

  const read = await points(player.page, uuids);
  expect(read.map(({ sync, points }) => [sync, points])).toEqual([
    [3, 3],
    [3, 3],
    [3, 3],
  ]);
  expect(read.map(({ permission }) => permission)).toEqual([0, 0, 0]);

  // Le changement arrive chez le joueur, avec son annonce.
  await player.page.evaluate(() => {
    const g = globalThis as any;
    g.__seen = [] as string[];
    g.__hook = Hooks.on('updateActiveEffect', (effect: any) => g.__seen.push(effect.uuid));
  });
  try {
    await gm.page.evaluate(async (uuids) => {
      for (const uuid of uuids)
        await (fromUuidSync(uuid) as any).update({ 'flags.world.essai.points': 2 });
    }, uuids);
    await settled(gm.page, player.page);
    expect((await points(player.page, uuids)).map(({ points }) => points)).toEqual([2, 2, 2]);
    expect(await player.page.evaluate(() => (globalThis as any).__seen)).toEqual(uuids);
  } finally {
    await player.page.evaluate(() => {
      const g = globalThis as any;
      Hooks.off('updateActiveEffect', g.__hook);
      delete g.__seen;
      delete g.__hook;
    });
  }
});

/** Un objet d'inventaire fictif qui porte un effet transféré, et le même non transféré. */
const carried = (type: 'weapon' | 'loot', origin: string) => ({
  name: 'Objet infusé (essai)',
  type,
  system: {},
  effects: [
    {
      name: 'Infusion transférée',
      transfer: true,
      origin,
      flags: { world: { essai: { id: 'essai-infusion', points: 3 } } },
      changes: [{ key: 'flags.world.essai.acts', mode: 2, value: '1' }],
    },
    {
      name: 'Infusion rangée',
      transfer: false,
      origin,
      flags: { world: { essai: { id: 'essai-infusion-rangee', points: 2 } } },
      changes: [{ key: 'flags.world.essai.acts', mode: 2, value: '10' }],
    },
  ],
});

const give = (gm: Page, equipped: boolean, type: 'weapon' | 'loot' = 'weapon') =>
  gm.evaluate(
    async ({ name, build, equipped }) => {
      const actor = game.actors.getName(name);
      const data = JSON.parse(build.replaceAll('"@origin"', JSON.stringify(actor.uuid)));
      if (data.type === 'weapon') data.system.equipped = equipped;
      const [item] = await actor.createEmbeddedDocuments('Item', [data]);
      return item.uuid as string;
    },
    { name: WORLD.character, build: JSON.stringify(carried(type, '@origin')), equipped },
  );

interface Carried {
  id: string;
  uuid: string;
  essai: unknown;
  origin: string;
  transfer: boolean;
}
interface Held {
  acts: number;
  items: { id: string; equipped: boolean | null; quantity: number | null; effects: Carried[] }[];
}
/** Ce qui suit l'objet d'une main à l'autre : tout, sauf l'UUID. */
const stable = ({ id, essai, origin, transfer }: Carried) => ({ id, essai, origin, transfer });

const holding = (page: Page, name: string): Promise<Held> =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      acts: (actor.flags.world?.essai?.acts ?? 0) as number,
      items: actor.items
        .filter((item: any) => item.name.includes('(essai)') && item.type !== 'action')
        .map((item: any) => ({
          id: item.id as string,
          equipped: (item.system.equipped ?? null) as boolean | null,
          quantity: (item.system.quantity ?? null) as number | null,
          effects: item.effects.map((effect: any) => ({
            id: effect.id as string,
            uuid: effect.uuid as string,
            essai: effect.flags.world?.essai,
            origin: effect.origin as string,
            transfer: effect.transfer as boolean,
          })),
        })),
    };
  }, name);

test('un effet transféré d’un objet agit même quand l’objet n’est pas équipé ; rangé non transféré, il n’agit pas', async ({
  gm,
  player,
}) => {
  const uuid = await give(gm.page, false);
  await settled(gm.page, player.page);
  for (const { page } of [gm, player]) {
    const seen = await holding(page, WORLD.character);
    expect(seen.items[0]!.equipped).toBe(false);
    // Seul le transféré agit (1), équipé ou non ; le rangé (10) jamais.
    expect(seen.acts).toBe(1);
  }
  await gm.page.evaluate(
    (uuid) => (fromUuidSync(uuid) as any).update({ 'system.equipped': true }),
    uuid,
  );
  await settled(gm.page, player.page);
  expect((await holding(player.page, WORLD.character)).acts).toBe(1);

  // L'éviter sans rien écrire : `isSuppressed`, que Foundry lit pour savoir si un effet agit.
  for (const { page } of [gm, player]) {
    const acts = await page.evaluate(
      ({ uuid, name }) => {
        const item = fromUuidSync(uuid) as any;
        const effect = item.effects.find((effect: any) => effect.transfer);
        Object.defineProperty(effect, 'isSuppressed', { configurable: true, get: () => true });
        const actor = game.actors.getName(name);
        actor.reset();
        const suppressed = (actor.flags.world?.essai?.acts ?? 0) as number;
        delete effect.isSuppressed;
        actor.reset();
        return { suppressed, back: (actor.flags.world?.essai?.acts ?? 0) as number };
      },
      { uuid, name: WORLD.character },
    );
    expect(acts).toEqual({ suppressed: 0, back: 1 });
  }
});

test('un objet infusé glissé d’une fiche à l’autre : une copie, avec l’effet, son identifiant et ses drapeaux', async ({
  gm,
  player,
}) => {
  const uuid = await give(gm.page, true);
  await settled(gm.page, player.page);
  const page = player.page;
  const before = await holding(page, WORLD.character);

  const open = (name: string, left: number) =>
    page.evaluate(
      async ({ name, left }) => {
        const { sheet } = game.actors.getName(name);
        await sheet.render(true);
        sheet.setPosition({ left, top: 0, width: 780 });
        return sheet.id as string;
      },
      { name, left },
    );
  // L'onglet d'abord : la seconde fiche, ouverte ensuite, ne couvre pas la première.
  const source = page.locator(`[id="${await open(WORLD.character, 0)}"]`);
  await source.locator('nav [data-tab="equipment"]').first().click();
  const row = source.locator(`[data-item-uuid="${uuid}"]`).first();
  await expect(row).toBeVisible();
  const target = page.locator(`[id="${await open(WORLD.ally, 800)}"]`);
  await row.dragTo(target.locator('.window-content').first());
  await expect.poll(async () => (await holding(gm.page, WORLD.ally)).items.length).toBe(1);
  await settled(page, gm.page);

  const original = await holding(gm.page, WORLD.character);
  const copy = await holding(gm.page, WORLD.ally);
  // L'original reste, inchangé : le glisser copie.
  expect(original).toEqual(before);
  // La copie a les mêmes effets, au même identifiant, avec leurs drapeaux et leur origine ; seul l'UUID change.
  expect(copy.items[0]!.effects.map(stable)).toEqual(before.items[0]!.effects.map(stable));
  expect(copy.items[0]!.effects.map((effect: Carried) => effect.uuid)).not.toEqual(
    before.items[0]!.effects.map((effect: Carried) => effect.uuid),
  );
  // L'effet transféré agit aussitôt chez le nouveau porteur, et toujours chez l'ancien.
  expect([original.acts, copy.acts]).toEqual([1, 1]);
});

/** L'échange d'Item Piles, demandé par son API : de la main du personnage à celle de l'allié. */
const trade = (gm: Page, uuid: string) =>
  gm.evaluate(
    async ({ uuid, to }) => {
      const item = fromUuidSync(uuid) as any;
      await (game as any).itempiles.API.transferItems(item.parent, game.actors.getName(to), [
        { _id: item.id, quantity: 1 },
      ]);
    },
    { uuid, to: WORLD.ally },
  );

test('@piles un objet infusé échangé par Item Piles : l’original part, la copie garde l’effet, son identifiant et ses drapeaux', async ({
  gm,
  player,
}) => {
  const strip = (seen: Held) => seen.items.map(({ effects }) => effects.map(stable));
  const uuid = await give(gm.page, false);
  await settled(gm.page, player.page);
  const before = await holding(gm.page, WORLD.character);
  await trade(gm.page, uuid);
  await settled(gm.page, player.page);
  expect(await holding(gm.page, WORLD.character)).toEqual({ acts: 0, items: [] });
  const copy = await holding(gm.page, WORLD.ally);
  expect(strip(copy)).toEqual(strip(before));
  expect(copy.acts).toBe(1);

  // Un objet qui s'empile, quand la cible en a déjà un semblable sans infusion.
  const plain = await gm.page.evaluate(
    async ({ to }) => {
      const [item] = await game.actors
        .getName(to)
        .createEmbeddedDocuments('Item', [{ name: 'Objet infusé (essai)', type: 'loot' }]);
      return item.id as string;
    },
    { to: WORLD.ally },
  );
  const loot = await give(gm.page, false, 'loot');
  await settled(gm.page, player.page);
  await trade(gm.page, loot);
  await settled(gm.page, player.page);
  // Rien ne s'empile ici : l'objet sans infusion reste à part, et la copie garde la sienne.
  const held = (await holding(gm.page, WORLD.ally)).items.filter(
    ({ equipped }) => equipped === null,
  );
  expect(held.map(({ id, quantity, effects }) => [id === plain, quantity, effects.length])).toEqual(
    [
      [true, 1, 0],
      [false, 1, 2],
    ],
  );
});
