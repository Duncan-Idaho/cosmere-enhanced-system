// Le catalogue : ce que fait un objet à son usage. Les objets sont fictifs ; `brace` est l'identifiant de l'action du
// système. L'entrée du module du banc est inscrite par `rule-module/rule.js`, comme le ferait un autre module.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const TEXT =
  '<p>On a hit, the target becomes Afflicted [1d6 + your ranks in Athletics vital] for 1 round.</p>';

/** Des actions du personnage ; rend leur UUID par nom. */
const equip = (page: Page, items: object[]) =>
  page.evaluate(
    async ({ character, items }) => {
      const actor = game.actors.getName(character);
      await actor.update({ 'system.skills.ath.rank': 2 });
      const created = await actor.createEmbeddedDocuments('Item', items);
      return Object.fromEntries(created.map((item: any) => [item.name, item.uuid])) as Record<
        string,
        string
      >;
    },
    { ...WORLD, items },
  );

const action = (name: string, id: string, more: object = {}) => ({
  name,
  type: 'action',
  system: {
    id,
    description: { value: TEXT },
    activation: { type: 'utility', cost: { type: 'act', value: 1 } },
  },
  ...more,
});

const find = (page: Page, uuid: string) =>
  page.evaluate(
    ({ id, uuid }) => game.modules.get(id).api.catalog.find(uuid) as Record<string, any> | null,
    { id: MODULE_ID, uuid },
  );

const read = (page: Page) =>
  page.evaluate((names) => {
    const states = (name: string) => [...game.actors.getName(name).statuses].sort() as string[];
    return {
      states: [states(names.character), states(names.adversary)],
      messages: game.messages.contents.map(
        (message: any) => Object.keys(message.flags) as string[],
      ) as string[][],
    };
  }, WORLD);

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

/** Le MJ change le réglage à la souris, dans la fenêtre « Automatisation ». */
async function setText(page: Page, value: 'on' | 'off') {
  await page.evaluate((id) => {
    const { type: Menu } = game.settings.menus.get(`${id}.automation`);
    return new Menu().render({ force: true });
  }, MODULE_ID);
  const form = page.locator(`#${MODULE_ID}-automation`);
  await form.locator('select[name="catalogText"]').selectOption(value);
  await form.locator('button[type="submit"]').click();
  await expect(form).toBeHidden();
}

test(
  'l’entrée d’un autre module est trouvée, et ce qui est écrit sur l’objet l’emporte',
  { tag: '@rule' },
  async ({ gm, player }) => {
    const pages = [gm.page, player.page];
    await setText(gm.page, 'on');
    const flags = { [MODULE_ID]: { action: { removes: [{ status: 'prone', from: 'self' }] } } };
    const items = await equip(gm.page, [
      action('Du module', 'ces-banc-action'),
      action('Écrite', 'ces-banc-action', {
        flags,
        effects: [
          {
            _id: 'cesbanceffet0000',
            name: 'Effet d’essai',
            transfer: false,
            flags: { [MODULE_ID]: { apply: { target: 'self', on: 'use' } } },
          },
        ],
      }),
      action('Abri', 'brace'),
    ]);
    await settled(...pages);

    for (const page of pages) {
      // L'entrée du module, et non le texte que le repli saurait lire ; le montant est calculé.
      expect(await find(page, items['Du module']!)).toEqual({
        from: 'module',
        movement: { distance: { rate: 0.5 } },
        cost: { type: 'act', value: 2 },
        applies: [
          {
            status: 'slowed',
            target: 'targets',
            on: 'hit',
            duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
            turnOf: 'origin',
          },
          {
            status: 'afflicted',
            target: 'targets',
            on: 'hit',
            value: { formula: '1d4+2', damageType: 'vital' },
          },
        ],
      });
      expect(await find(page, items['Écrite']!)).toEqual({
        from: 'item',
        removes: [{ status: 'prone', from: 'self' }],
        applies: [{ name: 'Effet d’essai', target: 'self', on: 'use' }],
      });
      expect(await find(page, items['Abri']!)).toEqual({
        from: 'builtin',
        applies: [{ status: 'braced', target: 'self', on: 'use' }],
      });
    }
  },
);

test('le repli par le texte suit son réglage ; en manuel, l’usage ne change rien', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  const items = await equip(gm.page, [action('Inconnue', 'ces-banc-inconnue')]);
  const uuid = items['Inconnue']!;
  await settled(...pages);
  for (const page of pages) expect(await find(page, uuid)).toBeNull();

  await setText(gm.page, 'on');
  await settled(...pages);
  for (const page of pages) {
    expect(await find(page, uuid)).toEqual({
      from: 'text',
      applies: [
        {
          status: 'afflicted',
          target: 'targets',
          on: 'use',
          value: { formula: '1d6+2', damageType: 'vital' },
          duration: { value: 1, units: 'rounds' },
        },
      ],
    });
  }

  const before = await read(gm.page);
  const source = () =>
    gm.page.evaluate((uuid) => JSON.stringify(fromUuidSync(uuid).toObject()), uuid);
  const written = await source();
  await useFromSheet(player.page, uuid);
  await expect.poll(async () => (await read(gm.page)).messages.length).toBe(1);
  await settled(...pages);
  const after = await read(gm.page);
  expect(after.states).toEqual(before.states);
  // La seule carte est celle du système.
  expect(after.messages.flat()).not.toContain(MODULE_ID);
  expect(await source()).toBe(written);

  await setText(gm.page, 'off');
  await settled(...pages);
  for (const page of pages) expect(await find(page, uuid)).toBeNull();
});
