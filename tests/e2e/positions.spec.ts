// Postures, jets résolus et positions : lus de la même façon chez le MJ et le joueur, sans rien changer au jeu ni créer
// de carte de chat. Les objets sont fictifs ; seuls leurs identifiants sont ceux du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

/** Une posture, une frappe et une esquive sur le personnage d'essai. */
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
      { name: 'Esquive d’essai', type: 'action', system: { id: 'dodge' } },
    ]);
    return Object.fromEntries(items.map((item: any) => [item.system.id, item.uuid as string]));
  }, names);

/** Ce que l'API dit, pour ce personnage et ces jetons. */
const read = (page: Page, items: Record<string, string>) =>
  page.evaluate(
    ({ id, character, adversary, ally, items }) => {
      const api = game.modules.get(id).api;
      const actor = game.actors.getName(character);
      const token = (name: string) => canvas.scene.tokens.getName(name).uuid as string;
      const mine = token(character);
      const foe = token(adversary);
      const summary = (roll: any) => ({
        d20: roll.d20,
        modifiers: roll.modifiers.map(({ label, outcome }: any) => `${label} ${outcome}`),
      });
      return {
        stance: api.stance(actor),
        rolls: api.data(actor).rolls.map(({ id, skills }: any) => [id, skills]),
        costs: api.rolls
          .costs(actor, items['dodge'])
          .map(({ resource, delta }: any) => [resource, delta]),
        inm: summary(api.rolls.resolve({ actor, skill: 'inm' })),
        strike: summary(api.rolls.resolve({ actor, item: items['frappe-essai'], targets: [foe] })),
        distance: api.positions.distance(mine, foe) as number,
        reach: api.positions.reach(actor) as number,
        enemies: api.positions.enemiesWithin(mine).length as number,
        allies: api.positions.alliesWithin(mine, 30).length as number,
        allyName: ally,
        messages: game.messages.size as number,
      };
    },
    { ...names, items },
  );

/** Place les jetons : l'adversaire à `gap` cases à droite du personnage, hostile. */
const place = (page: Page, gap: number) =>
  page.evaluate(
    async ({ character, adversary, ally, gap }) => {
      const token = (name: string) => canvas.scene.tokens.getName(name);
      await canvas.scene.updateEmbeddedDocuments(
        'Token',
        [
          { _id: token(character).id, x: 700, y: 500, disposition: 1 },
          { _id: token(adversary).id, x: 700 + 100 * (gap + 1), y: 500, disposition: -1 },
          { _id: token(ally).id, x: 700, y: 800, disposition: 1 },
        ],
        { animate: false },
      );
    },
    { ...names, gap },
  );

test('une posture, ses jets, ses coûts et les positions se lisent chez le MJ et le joueur', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await place(gm.page, 0);
  const items = await equip(gm.page);
  const messages = (await read(gm.page, items)).messages;

  await gm.page.evaluate(
    async ({ character }) => game.actors.getName(character).setMode('stance', 'flamestance'),
    names,
  );
  await expect.poll(async () => (await read(player.page, items)).stance).toBe('flamestance');
  await settled(...pages);
  const [mine, theirs] = [await read(gm.page, items), await read(player.page, items)];
  expect(theirs).toEqual(mine);
  expect(mine).toMatchObject({
    stance: 'flamestance',
    rolls: [['stance:flamestance', ['inm']]],
    costs: [],
    inm: { d20: 'advantage', modifiers: ['Posture d’essai applied'] },
    distance: 5,
    reach: 5,
    enemies: 1,
    allies: 1,
    messages,
  });

  // La posture quittée ne change plus rien ; une case d'écart n'est plus « à côté ».
  await gm.page.evaluate(
    async ({ character }) => game.actors.getName(character).setMode('stance', 'end-stance'),
    names,
  );
  await place(gm.page, 1);
  await expect.poll(async () => (await read(player.page, items)).distance).toBe(10);
  await settled(...pages);
  expect(await read(player.page, items)).toMatchObject({
    stance: null,
    rolls: [],
    inm: { d20: 'none', modifiers: [] },
    enemies: 0,
    messages,
  });
});

test('Prone et Braced sur la cible jouent sur la frappe, à portée pour Prone', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await place(gm.page, 0);
  const items = await equip(gm.page);
  const state = (status: string) =>
    gm.page.evaluate(
      async ({ id, adversary, status }) =>
        game.modules.get(id).api.states.apply(game.actors.getName(adversary), status),
      { ...names, status },
    );

  await state('prone');
  await settled(...pages);
  const near = await read(player.page, items);
  expect(near.strike.d20).toBe('advantage');

  await place(gm.page, 1);
  await expect.poll(async () => (await read(player.page, items)).distance).toBe(10);
  expect((await read(player.page, items)).strike.d20).toBe('none');

  await state('braced');
  await settled(...pages);
  const braced = await read(player.page, items);
  expect(braced.strike.d20).toBe('disadvantage');
  expect((await read(gm.page, items)).strike).toEqual(braced.strike);
  expect(braced.messages).toBe(near.messages);
});

test('un jet : Braced sur une seule des cibles, attaquant sans jeton, libellés sans crochets', async ({
  gm,
  player,
}) => {
  const pages = [gm.page, player.page];
  await place(gm.page, 0);
  const items = await equip(gm.page);
  await gm.page.evaluate(
    async ({ id, character, adversary }) => {
      const { states } = game.modules.get(id).api;
      await states.apply(game.actors.getName(adversary), 'braced');
      await states.apply(game.actors.getName(character), 'exhausted', { levels: 2 });
    },
    { ...names },
  );
  const strike = (page: Page, alone = false, attacker: string = names.character) =>
    page.evaluate(
      ({ id, adversary, ally, item, alone, attacker }) => {
        const token = (name: string) => canvas.scene.tokens.getName(name)?.uuid as string;
        const roll = game.modules.get(id).api.rolls.resolve({
          actor: game.actors.getName(attacker),
          item,
          targets: (alone ? [adversary] : [adversary, ally]).map(token),
        });
        return {
          d20: roll.d20,
          penalty: roll.penalty,
          modifiers: roll.modifiers.map(({ label, outcome }: any) => `${label} ${outcome}`),
        };
      },
      { ...names, item: items['frappe-essai']!, alone, attacker },
    );
  await settled(...pages);
  const braced = await strike(player.page);
  expect(braced).toMatchObject({ d20: 'disadvantage', penalty: 2 });
  expect(braced.modifiers.filter((line: string) => line.endsWith(' partial'))).toHaveLength(1);
  expect(braced.modifiers.join()).toContain('Exhausted (');
  expect(braced.modifiers.join()).not.toMatch(/[[\]]/);
  expect(await strike(gm.page)).toEqual(braced);

  // Un attaquant sans jeton sur la scène : son attaque de mêlée garde l'avantage contre Prone.
  await gm.page.evaluate(
    async ({ id, adversary }) => {
      const { states } = game.modules.get(id).api;
      await states.remove(game.actors.getName(adversary), 'braced');
      await states.apply(game.actors.getName(adversary), 'prone');
      await Actor.create({ name: 'Sans jeton d’essai', type: 'character' });
    },
    { ...names },
  );
  await settled(...pages);
  const away = await strike(gm.page, true, 'Sans jeton d’essai');
  expect(away.d20).toBe('advantage');
});
