// Une action du livre porte ses propres effets, que sa macro active et coupe à chaque usage : les états du socle les
// remplacent. L'action est retrouvée par l'empreinte de son identifiant ; rien de son contenu n'est recopié.
import type { Page } from '@playwright/test';
import { FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { HANDBOOK } from './modules';
import { MODULE_ID } from './world';

const V14 = process.env.E2E_GENERATION === '14';
const ACTION = 'eb20d6c71d32cc9eb44fbb7abe198d687af01d9fb7d490c72bf9f55d1806786f';

/** Donne l'action au personnage, avec 5 d'Investiture ; rend son UUID. */
const equip = (page: Page) =>
  page.evaluate(
    async ({ id, handbook, print, name }) => {
      const { catalog } = game.modules.get(id).api;
      for (const pack of game.packs) {
        if (pack.metadata.packageName !== handbook || pack.metadata.type !== 'Item') continue;
        const index = await pack.getIndex({ fields: ['system.id'] });
        const entry = index.find(
          ({ type, system }: any) =>
            type === 'action' && system?.id && catalog.fingerprint(system.id) === print,
        );
        if (!entry) continue;
        const actor = game.actors.getName(name);
        await actor.update({
          'system.resources.inv': { max: { useOverride: true, override: 5 }, value: 5 },
        });
        const data = (await pack.getDocument(entry._id)).toObject();
        const [item] = await actor.createEmbeddedDocuments('Item', [data]);
        return item.uuid as string;
      }
      throw new Error('action absente du Handbook');
    },
    { id: MODULE_ID, handbook: HANDBOOK, print: ACTION, name: HERO },
  );

const setMode = (page: Page, mode: 'manual' | 'auto') =>
  page.evaluate(
    ({ id, mode }) => game.settings.set(id, 'automation', { default: mode, rules: {} }),
    { id: MODULE_ID, mode },
  );

const read = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    const { str, spd } = actor.system.attributes;
    return {
      bonus: [str.bonus, spd.bonus] as number[],
      states: actor.effects.filter((effect: any) => effect.statuses.has('enhanced'))
        .length as number,
      inv: actor.system.resources.inv.value as number,
    };
  }, HERO);

/** Garde la dernière demande de règle, comme le fait la carte d'un module de cartes. */
const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__due = null;
    g.__dueHook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.rule === 'action.use' && event.phase === 'due') g.__due = event.request;
    });
  }, MODULE_ID);

const unlisten = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    if (g.__dueHook) Hooks.off(`${id}.rule`, g.__dueHook);
    delete g.__due;
    delete g.__dueHook;
  }, MODULE_ID);

/** Le clic sur le bouton de la carte. */
const accept = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    if (!g.__due) throw new Error('aucune demande');
    const request = g.__due;
    g.__due = null;
    return game.modules
      .get(id)
      .api.rules.run(request)
      .then(() => undefined);
  }, MODULE_ID);

/** Utilise l'action depuis la fiche, dépense comprise. */
async function use(page: Page, uuid: string, others: Page[]) {
  const sheetId = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    return sheet.id as string;
  }, HERO);
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
  const dialog = page.locator('.item-consume');
  await dialog.locator('[data-action="continue"]').click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), HERO);
  await settled(page, ...others);
}

/** Les effets de l'action elle-même : actifs selon sa macro, et rien de nous sur l'objet. */
const source = (page: Page, uuid: string) =>
  page.evaluate(
    ({ id, uuid }) => {
      const item = fromUuidSync(uuid);
      return {
        on: item.effects.map((effect: any) => !effect.disabled) as boolean[],
        ours: JSON.stringify(item.toObject()).includes(id),
      };
    },
    { id: MODULE_ID, uuid },
  );

const switchOn = (page: Page, uuid: string) =>
  page.evaluate(async (uuid) => {
    const item = fromUuidSync(uuid);
    const updates = item.effects.map(({ id }: any) => ({ _id: id, disabled: false }));
    await item.updateEmbeddedDocuments('ActiveEffect', updates);
  }, uuid);

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player]) await unlisten(page);
});

for (const who of ['joueur', 'MJ'] as const) {
  for (const mode of ['auto', 'manual'] as const) {
    test(
      `un seul bonus, prolongé par un nouvel usage, puis fini : ${who}, ${mode}`,
      { tag: '@handbook' },
      async ({ gm, player }) => {
        const page = who === 'MJ' ? gm.page : player.page;
        const both = [gm.page, player.page];
        const uuid = await equip(gm.page);
        await setMode(gm.page, mode);
        await settled(...both);
        const combat = await seat(gm.page, player.page);
        await combat.start();
        await combat.activate(player.page, HERO);
        await listen(page);

        const expectAll = async (expected: object) => {
          for (const each of both) expect(await read(each)).toEqual(expected);
        };
        const play = async (before: object, after: object) => {
          await use(page, uuid, both);
          if (mode === 'manual') {
            await expectAll(before);
            await accept(page);
            await settled(...both);
          }
          await expectAll(after);
        };
        await expectAll({ bonus: [0, 0], states: 0, inv: 5 });

        // En manuel, l'effet du livre agit seul jusqu'au clic.
        await play({ bonus: [1, 1], states: 0, inv: 4 }, { bonus: [1, 1], states: 2, inv: 4 });
        await combat.nextRound();
        await combat.activate(player.page, HERO);
        await expectAll({ bonus: [1, 1], states: 2, inv: 4 });
        const again = { bonus: [1, 1], states: 2, inv: 3 };
        await play(again, again);
        // La fin du tour où il aurait fini sans cela.
        await combat.activate(gm.page, FOE);
        await expectAll(again);

        await combat.nextRound();
        await combat.activate(player.page, HERO);
        await expectAll(again);
        await combat.activate(gm.page, FOE);
        if (!V14) {
          // Foundry 13 ne compte pas les tours : l'état se retire à la main.
          await expectAll(again);
          await page.evaluate(
            ({ id, name }) =>
              game.modules.get(id).api.states.remove(game.actors.getName(name), 'enhanced'),
            { id: MODULE_ID, name: HERO },
          );
          await settled(...both);
        }
        await expectAll({ bonus: [0, 0], states: 0, inv: 3 });

        // Après la fin, un nouvel usage donne de nouveau un seul bonus.
        await use(page, uuid, both);
        if (mode === 'manual') await accept(page);
        await settled(...both);
        await expectAll({ bonus: [1, 1], states: 2, inv: 2 });
        await page.evaluate(
          ({ id, name }) =>
            game.modules.get(id).api.states.remove(game.actors.getName(name), 'enhanced'),
          { id: MODULE_ID, name: HERO },
        );
        await settled(...both);
        await expectAll({ bonus: [0, 0], states: 0, inv: 2 });
        expect((await source(page, uuid)).ours).toBe(false);
      },
    );
  }
}

test(
  'effet du livre déjà actif : écarté en auto ; en manuel, sans clic, l’action reste celle du livre',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    const both = [gm.page, player.page];
    const uuid = await equip(gm.page);
    await switchOn(gm.page, uuid);
    await settled(...both);
    const bonus = async () => {
      const found = [];
      for (const page of both) found.push((await read(page)).bonus.join());
      return found;
    };
    expect(await bonus()).toEqual(['1,1', '1,1']);

    await setMode(gm.page, 'auto');
    await settled(...both);
    expect(await bonus()).toEqual(['0,0', '0,0']);
    await use(player.page, uuid, both);
    expect(await bonus()).toEqual(['1,1', '1,1']);
    // Retour en manuel : les états posés restent seuls à compter.
    await switchOn(gm.page, uuid);
    await setMode(gm.page, 'manual');
    await settled(...both);
    expect(await bonus()).toEqual(['1,1', '1,1']);

    // Sans module de cartes ni clic : la bascule du livre, telle quelle.
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      const ids = actor.effects.map(({ id }: any) => id);
      await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
    }, HERO);
    await settled(...both);
    expect(await bonus()).toEqual(['1,1', '1,1']);
    await use(player.page, uuid, both);
    expect((await source(gm.page, uuid)).on).toEqual([false, false]);
    expect(await bonus()).toEqual(['0,0', '0,0']);
    await use(player.page, uuid, both);
    expect(await bonus()).toEqual(['1,1', '1,1']);
  },
);
