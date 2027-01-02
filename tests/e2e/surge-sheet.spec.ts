// Les actions de surge sur la fiche (issue #141) : sous leur surge, et « Réinfuser » à qui a de quoi infuser.
import type { Page } from '@playwright/test';
import { FOE, HERO } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { type BookItem, give } from './handbook';
import { MODULE_ID } from './world';

const FLIGHT = 'ces-gravitation-flight';
const LASH = 'ces-gravitation-lash-opponent';
const REINFUSE = 'ces-reinfuse';
const POWER = { name: 'Gravitation (essai)', type: 'power', system: { id: 'grv' } };

const tagged = { tag: '@handbook' };

const create = (page: Page, name: string, items: object[]) =>
  page.evaluate(
    ([name, items]) =>
      game.actors
        .getName(name)
        .createEmbeddedDocuments('Item', items)
        .then(() => undefined),
    [name, items] as const,
  );

const remove = (page: Page, name: string, id: string) =>
  page.evaluate(
    ([name, id]) =>
      game.actors
        .getName(name)
        .items.find((item: any) => item.system.id === id)
        .delete()
        .then(() => undefined),
    [name, id] as const,
  );

const owns = (page: Page, name: string, id: string) =>
  page.evaluate(
    ([name, id]) =>
      game.actors.getName(name).items.filter((item: any) => item.system.id === id).length,
    [name, id] as const,
  );

/** La fiche ouverte sur ses actions : pour chaque section, son titre et les `system.id` de ses lignes, dans l'ordre. */
async function sections(page: Page, name: string, shot?: string) {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    sheet.setPosition({ left: 0, top: 0, height: window.innerHeight });
    return sheet.id as string;
  }, name);
  const sheet = page.locator(`[id="${id}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  const tab = sheet.locator('.tab[data-tab="actions"]');
  await expect(tab.locator('ul.item-list[data-section-id]').first()).toBeVisible();
  const read = await page.evaluate(
    ([id, name]) => {
      const actor = game.actors.getName(name);
      const tab = document.getElementById(id)!.querySelector('.tab[data-tab="actions"]')!;
      return [...tab.querySelectorAll('ul.item-list[data-section-id]')]
        .map((section) => ({
          title: section.querySelector('.title')!.textContent!.trim(),
          items: [...section.querySelectorAll<HTMLElement>('[data-item-uuid]')]
            .map((row) => row.dataset.itemUuid!)
            .map((uuid) => {
              const found = fromUuidSync(uuid, { relative: actor }) as any;
              return (found?.system?.id ?? uuid) as string;
            }),
        }))
        .filter(({ items }) => items.length);
    },
    [id, name] as const,
  );
  if (shot && process.env.SHOTS) {
    await sheet.screenshot({ path: `${process.env.SHOTS}/${shot}.png` });
  }
  await page.evaluate((name) => game.actors.getName(name).sheet.close(), name);
  return read;
}

const where = (read: Awaited<ReturnType<typeof sections>>, action: string) =>
  read.filter(({ items }) => items.includes(action)).map(({ title }) => title);

test('les actions de surge sont sous leur surge, personnage neuf ou copié', async ({
  gm,
  player,
}) => {
  await create(player.page, HERO, [POWER]);
  await expect.poll(() => owns(gm.page, HERO, LASH)).toBe(1);
  await settled(player.page, gm.page);
  const read = await sections(player.page, HERO, 'essai-heros');
  expect(where(read, FLIGHT)).toEqual([expect.stringContaining('Gravitation')]);
  expect(where(read, LASH)).toEqual(where(read, FLIGHT));
  expect(where(read, REINFUSE)).toEqual([expect.not.stringContaining('Gravitation')]);

  await gm.page.evaluate(
    (name) => game.actors.getName(name).clone({ name: 'Copie (essai)' }, { save: true }),
    HERO,
  );
  await settled(gm.page);
  const copy = await sections(gm.page, 'Copie (essai)');
  expect(where(copy, FLIGHT)).toEqual([expect.stringContaining('Gravitation')]);
  expect(await owns(gm.page, 'Copie (essai)', FLIGHT)).toBe(1);

  // La copie est à elle : y supprimer ne touche pas la surge de l'original.
  await remove(gm.page, 'Copie (essai)', FLIGHT);
  await remove(gm.page, 'Copie (essai)', 'grv');
  await expect.poll(() => owns(gm.page, 'Copie (essai)', LASH)).toBe(0);
  await settled(gm.page, player.page);
  const after = await sections(gm.page, HERO);
  expect(where(after, LASH)).toEqual([expect.stringContaining('Gravitation')]);
  await gm.page.evaluate(() => game.actors.getName('Copie (essai)').delete());
});

test('une action déjà donnée est rangée sans être recréée, et une seule fois', async ({ gm }) => {
  // Sans surge, l'action du pack n'a pas de quoi se ranger : comme un personnage d'avant.
  await gm.page.evaluate(
    async ([id, name, flight]) => {
      const documents = await game.packs.get(`${id}.actions`).getDocuments();
      const data = documents.find((each: any) => each.system.id === flight).toObject();
      data.system.description.value = '<p>Retouchée</p>';
      await game.actors.getName(name).createEmbeddedDocuments('Item', [data]);
    },
    [MODULE_ID, HERO, FLIGHT] as const,
  );
  const own = () =>
    gm.page.evaluate(
      ([name, flight]) => {
        const item = game.actors.getName(name).items.find((each: any) => each.system.id === flight);
        return {
          id: item.id as string,
          text: item.system.description.value as string,
          parents: Object.values(item.system.relationships ?? {}).length,
        };
      },
      [HERO, FLIGHT] as const,
    );
  const before = await own();
  expect(before.parents).toBe(0);
  await create(gm.page, HERO, [POWER]);
  await expect.poll(async () => (await own()).parents).toBe(1);
  expect(await own()).toEqual({ ...before, parents: 1 });
  expect(await owns(gm.page, HERO, FLIGHT)).toBe(1);

  // La relation retirée par le MJ ne revient pas.
  await gm.page.evaluate(
    async ([name, flight]) => {
      const item = game.actors.getName(name).items.find((each: any) => each.system.id === flight);
      const [key] = Object.keys(item.system.relationships);
      await item.update({ [`system.relationships.-=${key}`]: null });
    },
    [HERO, FLIGHT] as const,
  );
  await create(gm.page, HERO, [{ name: 'Autre (essai)', type: 'action', system: { id: 'autre' } }]);
  await settled(gm.page);
  expect((await own()).parents).toBe(0);
});

test('« Réinfuser » n’est donnée et gardée que pour qui a de quoi infuser', async ({
  gm,
  player,
}) => {
  const basic = { name: 'Pack (essai)', type: 'action', system: { id: 'basic-actions-pack' } };
  await create(gm.page, HERO, [basic]);
  await expect.poll(() => owns(gm.page, HERO, 'ces-stand-up')).toBe(1);
  await settled(gm.page);
  expect(await owns(gm.page, HERO, REINFUSE)).toBe(0);

  await create(player.page, HERO, [POWER]);
  await expect.poll(() => owns(gm.page, HERO, REINFUSE)).toBe(1);
  await settled(player.page, gm.page);
  await remove(player.page, HERO, 'grv');
  await expect.poll(() => owns(gm.page, HERO, REINFUSE)).toBe(0);

  await create(player.page, HERO, [POWER]);
  await expect.poll(() => owns(gm.page, HERO, REINFUSE)).toBe(1);
  await gm.page.evaluate(
    ([name, id]) =>
      game.actors
        .getName(name)
        .items.find((item: any) => item.system.id === id)
        .update({ name: 'À moi' })
        .then(() => undefined),
    [HERO, REINFUSE] as const,
  );
  await remove(player.page, HERO, 'grv');
  await expect.poll(() => owns(gm.page, HERO, FLIGHT)).toBe(0);
  await settled(player.page, gm.page);
  expect(await owns(gm.page, HERO, REINFUSE)).toBe(1);

  // Supprimée exprès : elle ne revient pas tant que la surge est là.
  await create(player.page, HERO, [POWER]);
  await expect.poll(() => owns(gm.page, HERO, FLIGHT)).toBe(1);
  await remove(player.page, HERO, REINFUSE);
  await create(player.page, HERO, [{ ...POWER, name: 'Tension (essai)', system: { id: 'tsn' } }]);
  await expect.poll(() => owns(gm.page, HERO, 'ces-tension-rigid-clothing')).toBe(1);
  await settled(player.page, gm.page);
  expect(await owns(gm.page, HERO, REINFUSE)).toBe(0);
});

/** Les neuf actions de surge, chacune avec sa surge telle que la fiche la nomme. */
const NINE = {
  [FLIGHT]: 'grv',
  [LASH]: 'grv',
  'ces-adhesion-full-lashing': 'adh',
  'ces-adhesion-adhesive-trap': 'adh',
  'ces-tension-rigid-clothing': 'tsn',
  'ces-tension-surface-tension': 'tsn',
  'ces-illumination-disguising-another': 'ill',
  'ces-illumination-simple-illusion': 'ill',
  'ces-abrasion-reverse-abrasion': 'abr',
};
const TALENTS = [
  'f8bd54daf57dc55b24a21106f2dd9133297867754a1e7fa9c25e960f5e30cf0b',
  '09a4908c177a19d4a89814b7e36ba31c6fe4ac07836f7725d870c558f7a9eff0',
  '942705f6e155efdc500fef3213c051e5ff4220b012ca1fce41c18122162463ce',
  '776ff03c77fa67e3fb1e7a4d5448acd920eb81feb7fd71096297240255c610de',
] as unknown as BookItem[];

test('avec les surges du livre, les neuf actions sont sous la leur', tagged, async ({ gm }) => {
  await give(gm.page, HERO, ['grv', 'adh', 'tsn', 'ill', 'abr', ...TALENTS], {
    grv: 2,
    adh: 2,
    tsn: 2,
    ill: 2,
    abr: 2,
  });
  for (const action of Object.keys(NINE)) {
    await expect.poll(() => owns(gm.page, HERO, action), action).toBe(1);
  }
  await settled(gm.page);
  const names = await gm.page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return Object.fromEntries(
      actor.items
        .filter(({ type }: any) => type === 'power')
        .map(({ system, name }: any) => [system.id, name]),
    ) as Record<string, string>;
  }, HERO);
  const read = await sections(gm.page, HERO, 'livre-heros');
  console.log(JSON.stringify(read));
  for (const [action, surge] of Object.entries(NINE)) {
    expect(where(read, action), action).toEqual([expect.stringContaining(names[surge]!)]);
  }
});

test(
  'la fiche d’un adversaire n’a pas de section par surge : ses actions restent ensemble',
  tagged,
  async ({ gm }) => {
    await gm.page.evaluate(
      async ([name]) => {
        const pack = game.packs.get('cosmere-rpg-stormlight-handbook.surges');
        const documents = await pack.getDocuments();
        const power = documents.find(
          (each: any) => each.type === 'power' && each.system.id === 'grv',
        );
        const action = [...power.items].find((each: any) => each.system.id === 'gravitation');
        await game.actors.getName(name).createEmbeddedDocuments('Item', [action.toObject()]);
      },
      [FOE] as const,
    );
    await expect.poll(() => owns(gm.page, FOE, FLIGHT)).toBe(1);
    await settled(gm.page);
    const read = await sections(gm.page, FOE, 'livre-adversaire');
    expect(where(read, FLIGHT)).toEqual(where(read, 'gravitation'));
    expect(where(read, REINFUSE)).toEqual(where(read, 'gravitation'));
  },
);

test(
  'un talent de surge sans parent va dans « Miscellaneous », sous sa voie il y est rangé',
  tagged,
  async ({ gm }) => {
    // Ce que le socle ajoute est une action, jamais là : seul un objet qui en porte peut y tomber.
    await give(gm.page, HERO, ['adh', TALENTS[1]!], { adh: 2 });
    await expect.poll(() => owns(gm.page, HERO, 'ces-adhesion-adhesive-trap')).toBe(1);
    await settled(gm.page);
    const alone = await sections(gm.page, HERO);
    expect(where(alone, 'adhesive-trap')).toEqual(['Miscellaneous Actions']);

    await remove(gm.page, HERO, 'adhesive-trap');
    await gm.page.evaluate(async (name) => {
      const pack = game.packs.get('cosmere-rpg-stormlight-handbook.radiant-paths');
      const documents = await pack.getDocuments();
      const path = documents.find(
        (each: any) => each.type === 'path' && each.system.id === 'windrunner',
      );
      await game.actors.getName(name).createEmbeddedDocuments('Item', [path.toObject()]);
    }, HERO);
    await settled(gm.page);
    await give(gm.page, HERO, [TALENTS[1]!]);
    await settled(gm.page);
    const under = await sections(gm.page, HERO, 'livre-voie');
    console.log(JSON.stringify(under));
    expect(where(under, 'adhesive-trap')).not.toContain('Miscellaneous Actions');
  },
);

test('à la montée de version, une « Réinfuser » ajoutée sans marque est reprise, une fois', async ({
  gm,
}) => {
  const give = () =>
    gm.page.evaluate(
      async ([id, name, action]) => {
        const documents = await game.packs.get(`${id}.actions`).getDocuments();
        const data = documents.find((each: any) => each.system.id === action).toObject();
        await game.actors.getName(name).createEmbeddedDocuments('Item', [data]);
      },
      [MODULE_ID, HERO, REINFUSE] as const,
    );
  /** Comme au démarrage : le réglage remis repasse sur tous les personnages. */
  const pass = async () => {
    for (const on of [false, true]) {
      await gm.page.evaluate(([id, on]) => game.settings.set(id, 'surgeActions', on), [
        MODULE_ID,
        on,
      ] as const);
      await settled(gm.page);
    }
  };
  await give();
  await settled(gm.page);
  expect(await owns(gm.page, HERO, REINFUSE)).toBe(1);

  await gm.page.evaluate((id) => game.settings.set(id, 'reinfuseSorted', 'no'), MODULE_ID);
  await pass();
  await expect.poll(() => owns(gm.page, HERO, REINFUSE)).toBe(0);

  await give();
  await pass();
  expect(await owns(gm.page, HERO, REINFUSE)).toBe(1);
});
