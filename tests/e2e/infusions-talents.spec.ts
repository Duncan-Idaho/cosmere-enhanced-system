// Ce que les talents changent aux infusions, le soin au début du tour du porteur, et une seule défense par surge
// (docs/api.md, § 11, issue #95). Objets fictifs ; une compétence de base
// tient lieu de surge, que seul le Handbook enregistre.
import type { Page } from '@playwright/test';
import { FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { automate, invest, invested } from './upkeep';
import { MODULE_ID } from './world';

const TALENT = 'essai-talent-long';
const steps = [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }];
const activation = {
  type: 'utility',
  cost: { type: 'act', value: 1 },
  consumption: [
    {
      type: 'resource',
      resource: 'inv',
      value: { min: 1, max: 5, actual: 3 },
      matchDocument: { steps },
    },
  ],
};
const stored = (id: string, statuses: string[], apply: object) => ({
  _id: id,
  name: id,
  transfer: false,
  statuses,
  flags: { [MODULE_ID]: { apply: { target: 'targets', on: 'infuse', ...apply } } },
});
const LASH = {
  name: 'Entraver (essai)',
  type: 'action',
  system: { id: 'essai-entraver', activation },
  effects: [
    stored('essaisans0000000', ['slowed'], { withoutTalent: TALENT }),
    stored('essaiavec0000000', ['restrained'], { talent: TALENT }),
  ],
  flags: {
    [MODULE_ID]: {
      action: {
        infuses: { surge: 'ath', into: ['character'], max: { ranks: 'ath', talent: TALENT } },
      },
    },
  },
};
const LONG = {
  name: 'Longue entrave (essai)',
  type: 'talent',
  system: { id: TALENT },
  flags: {
    [MODULE_ID]: {
      action: { infusionUpkeep: { surges: ['ath'], every: { ranks: 'ath' } } },
    },
  },
};

const give = (gm: Page, items: object[]) =>
  gm.evaluate(
    async ([name, items]) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.skills.ath.rank': 2 });
      await actor.createEmbeddedDocuments('Item', items);
    },
    [HERO, items] as const,
  );

/** Le joueur vise l'adversaire, utilise l'action et valide la dépense proposée (3). */
async function lash(player: Page) {
  await player.evaluate(
    ([hero, foe]) => {
      const token = canvas.tokens.placeables.find((each: any) => each.name === foe);
      token.setTarget(true, { releaseOthers: true });
      const actor = game.actors.getName(hero);
      const item = actor.items.find((each: any) => each.system.id === 'essai-entraver');
      void actor.useItem(item);
    },
    [HERO, FOE] as const,
  );
  const consume = player.locator('.item-consume');
  await consume.locator('input[type="number"]').fill('3');
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
}

const onFoe = (page: Page) =>
  page.evaluate(
    ([id, foe]) =>
      game.modules
        .get(id)
        .api.infusions.on(game.actors.getName(foe))
        .map(({ points, upkeep, effect }: any) => ({
          points,
          upkeep,
          statuses: [...fromUuidSync(effect).statuses],
        })),
    [MODULE_ID, FOE] as const,
  );

for (const [title, items, expected, left] of [
  ['sans le talent : 1 point', [LASH], { points: 1, upkeep: {}, statuses: ['slowed'] }, 4],
  [
    'avec : jusqu’aux rangs, plus lente, et l’autre effet',
    [LASH, LONG],
    { points: 2, upkeep: { every: { ranks: 'ath' } }, statuses: ['restrained'] },
    3,
  ],
] as const) {
  test(`un talent change ce qui est posé, ${title}`, async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    await invest(gm.page, 5);
    await give(gm.page, [...items]);
    await settled(gm.page, player.page);
    await lash(player.page);
    await expect.poll(() => onFoe(gm.page)).toEqual([expected]);
    // Payé 3 ; ce qui dépasse la limite est rendu.
    await expect.poll(() => invested(gm.page)).toBe(left);
  });
}

const health = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.hea.value as number, FOE);

test('une infusion soigne au début du tour de son porteur, pas deux fois dans le round', async ({
  gm,
  player,
}) => {
  const { page } = gm;
  await automate(page, 'auto');
  await invest(page, 5);
  await page.evaluate(
    async ([id, hero, foe]) => {
      const author = game.actors.getName(hero);
      const target = game.actors.getName(foe);
      await author.update({ 'system.skills.ath.rank': 1 });
      await target.update({
        'system.resources.hea.max': { override: 30, useOverride: true },
      });
      await target.update({ 'system.resources.hea.value': 5 });
      const change = { key: `flags.${id}.healing`, mode: 2, value: '{"formula":"3"}' };
      const [item] = await author.createEmbeddedDocuments('Item', [
        {
          name: 'Soigner (essai)',
          type: 'action',
          system: { id: 'essai-soigner' },
          flags: { [id]: { action: { infuses: { surge: 'ath', into: ['character'] } } } },
          effects: [
            {
              name: 'Soin',
              transfer: false,
              changes: [change],
              flags: { [id]: { apply: { target: 'targets', on: 'infuse' } } },
            },
          ],
        },
      ]);
      await game.modules
        .get(id)
        .api.infusions.infuse(author, { surge: 'ath', points: 3, into: target, origin: item.uuid });
    },
    [MODULE_ID, HERO, FOE] as const,
  );
  const combat = await seat(page, player.page);
  await combat.start();
  await combat.activate(page, FOE);
  await expect.poll(() => health(page)).toBe(8);
  await combat.wait();
  // La même demande, rejouée : ce tour a déjà soigné.
  const again = await page.evaluate(
    async ([id, foe]) => {
      const { rules, infusions } = game.modules.get(id).api;
      const actor = game.actors.getName(foe);
      const [{ effect }] = infusions.on(actor);
      const data = { effect, round: game.combat.round, speed: null };
      return rules.run({ rule: 'infusion.heal', actor: actor.uuid, combat: game.combat.id, data });
    },
    [MODULE_ID, FOE] as const,
  );
  expect(again).toBeNull();
  expect(await health(page)).toBe(8);
});

test('la formule du soin se lit avec les rangs de l’auteur, sans le pouvoir', async ({ gm }) => {
  const total = await gm.page.evaluate(
    async ([id, hero, foe]) => {
      const author = game.actors.getName(hero);
      const target = game.actors.getName(foe);
      await author.update({ 'system.skills.ath.rank': 2 });
      const { infusions, rules } = game.modules.get(id).api;
      const done = await infusions.infuse(author, { surge: 'ath', points: 1, into: target });
      const effect = fromUuidSync(done.change.after.effect);
      const value = '{"formula":"1@scalar.power.ath.die + @skills.ath.mod"}';
      await effect.update({ changes: [{ key: `flags.${id}.healing`, mode: 2, value }] });
      const data = { effect: effect.uuid, round: 1, speed: null };
      const event = await rules.run({ rule: 'infusion.heal', actor: target.uuid, data });
      return game.messages.get(event.messages[0]).rolls[0].formula as string;
    },
    [MODULE_ID, HERO, FOE] as const,
  );
  expect(total).toMatch(/^1d6 \+ \d+/);
});

test('deux infusions d’une même surge sur une défense : un seul bonus, le plus fort', async ({
  gm,
}) => {
  const bonuses = await gm.page.evaluate(
    async ([id, hero, foe]) => {
      const { infusions } = game.modules.get(id).api;
      const target = game.actors.getName(foe);
      const bonus = () => target.system.defenses.phy.bonus as number;
      const before = bonus();
      const ids: string[] = [];
      for (const value of ['2', '4']) {
        const done = await infusions.infuse(game.actors.getName(hero), {
          surge: 'tsn',
          points: 1,
          into: target,
        });
        ids.push(done.change.after.id);
        const effect = fromUuidSync(done.change.after.effect);
        await effect.update({ changes: [{ key: 'system.defenses.phy.bonus', mode: 2, value }] });
      }
      const both = bonus() - before;
      await infusions.end(ids[1]);
      return [both, bonus() - before];
    },
    [MODULE_ID, HERO, FOE] as const,
  );
  expect(bonuses).toEqual([4, 2]);
});
