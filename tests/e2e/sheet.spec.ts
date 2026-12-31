// Les greffes sur la fiche du système et la palette du jeton, à la souris, en MJ et en joueur : états à valeur, actions
// grisées, vitesse modifiée et sa fenêtre, blessure de Shardblade ; coupées par le réglage, et sans effet sur les règles.
import type { Locator, Page } from '@playwright/test';
import { FOE, seat } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const names = { id: MODULE_ID, ...WORLD };

const effects = (page: Page, status: string) =>
  page.evaluate(
    ({ name, status }) =>
      game.actors
        .getName(name)
        .effects.filter((effect: any) => effect.statuses.has(status))
        .map((effect: any) => effect.name as string)
        .sort() as string[],
    { name: WORLD.character, status },
  );

const messages = (page: Page) => page.evaluate(() => game.messages.size as number);

const toggle = (gm: Page, status: string, active = true) =>
  gm.evaluate(
    ({ name, status, active }) => game.actors.getName(name).toggleStatusEffect(status, { active }),
    { name: WORLD.character, status, active },
  );

const setSheet = (gm: Page, value: boolean) =>
  gm.evaluate(({ id, value }) => game.settings.set(id, 'sheet', value), { id: MODULE_ID, value });

const speedRule = (gm: Page, mode: 'manual' | 'auto') =>
  gm.evaluate(
    ({ id, mode }) =>
      game.settings.set(id, 'automation', { default: 'manual', rules: { 'speed.net': mode } }),
    { id: MODULE_ID, mode },
  );

async function openSheet(page: Page, tab?: string): Promise<Locator> {
  const id = await page.evaluate(async (name) => {
    const { sheet } = game.actors.getName(name);
    await sheet.render(true);
    sheet.setPosition({ left: 0, top: 0 });
    return sheet.id as string;
  }, WORLD.character);
  const sheet = page.locator(`[id="${id}"]`);
  if (tab) await sheet.locator(`nav [data-tab="${tab}"]`).first().click();
  return sheet;
}

const closeSheet = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).sheet.close(), WORLD.character);

const condition = (sheet: Locator, status: string) =>
  sheet.locator(`.conditions-set [data-id="${status}"] [data-action="cycle-condition"]`);

/** La palette des états du jeton, ouverte par un clic droit sur lui. */
async function openPalette(page: Page): Promise<Locator> {
  const hud = page.locator('#token-hud');
  const effects = hud.locator('.status-effects');
  await expect(async () => {
    const { x, y } = await page.evaluate((name) => {
      const token = canvas.tokens.placeables.find((token: any) => token.name === name);
      return canvas.clientCoordinatesFromCanvas(token.center);
    }, WORLD.character);
    await page.mouse.move(x, y - 150);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.click(x, y, { button: 'right' });
    await hud
      .locator('[data-action="togglePalette"][data-palette="effects"]')
      .click({ timeout: 3_000 });
    await expect(effects).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return hud;
}

/** La dernière fenêtre ouverte : la précédente peut être encore en train de se fermer. */
const valueDialog = (page: Page) =>
  page.locator('.application.dialog:has(.ces-state-value)').last();

test('fiche : la valeur est demandée, plusieurs se cumulent, chacun se retire', async ({
  gm,
  player,
}) => {
  for (const { page } of [player, gm]) {
    const sheet = await openSheet(page, 'effects');
    const dialog = valueDialog(page);

    // Annulé : rien.
    await condition(sheet, 'enhanced').click();
    await dialog.locator('[data-action="cancel"]').click();
    await expect(dialog).toHaveCount(0);
    await settled(page, gm.page);
    expect(await effects(gm.page, 'enhanced')).toEqual([]);

    await condition(sheet, 'enhanced').click();
    await dialog.locator('input[name="amount"]').fill('2');
    await dialog.locator('select[name="attribute"]').selectOption('spd');
    await dialog.locator('[data-action="add"]').click();
    await expect.poll(() => effects(gm.page, 'enhanced')).toEqual(['Enhanced [+2 Speed]']);
    // L'API lit la valeur saisie, et le système en tient compte.
    expect(
      await gm.page.evaluate(({ id, character }) => {
        const actor = game.actors.getName(character);
        const state = game.modules.get(id).api.states.get(actor, 'enhanced');
        return [state.instances[0].value, actor.system.attributes.spd.bonus];
      }, names),
    ).toEqual([{ attribute: 'spd', amount: 2 }, 2]);

    await expect(dialog).toHaveCount(0);
    await condition(sheet, 'enhanced').click();
    await dialog.locator('select[name="attribute"]').selectOption('str');
    await dialog.locator('[data-action="add"]').click();
    await expect
      .poll(() => effects(gm.page, 'enhanced'))
      .toEqual(['Enhanced [+1 Strength]', 'Enhanced [+2 Speed]']);

    await expect(dialog).toHaveCount(0);
    await condition(sheet, 'enhanced').click();
    await dialog.locator('label', { hasText: 'Speed]' }).locator('input').check();
    await dialog.locator('[data-action="remove"]').click();
    await expect.poll(() => effects(gm.page, 'enhanced')).toEqual(['Enhanced [+1 Strength]']);

    // Un seul : il est déjà coché.
    await expect(dialog).toHaveCount(0);
    await condition(sheet, 'enhanced').click();
    await dialog.locator('[data-action="remove"]').click();
    await expect.poll(() => effects(gm.page, 'enhanced')).toEqual([]);
    await expect(dialog).toHaveCount(0);

    // Un état sans valeur garde le clic du système.
    await condition(sheet, 'prone').click();
    await expect.poll(() => effects(gm.page, 'prone')).toEqual(['Prone']);
    await condition(sheet, 'prone').click();
    await expect.poll(() => effects(gm.page, 'prone')).toEqual([]);
    await expect(dialog).toHaveCount(0);
    await closeSheet(page);
  }
  expect(await messages(gm.page)).toBe(0);
});

test('palette du jeton : la valeur est demandée ; une saisie invalide revient ; clic droit en surimpression', async ({
  gm,
  player,
}) => {
  for (const { page } of [player, gm]) {
    let hud = await openPalette(page);
    const dialog = valueDialog(page);
    await hud.locator('[data-status-id="afflicted"]').click();
    await dialog.locator('input[name="formula"]').fill('beaucoup');
    await dialog.locator('[data-action="add"]').click();
    await expect(
      page.locator('#notifications .notification.warning').filter({ hasText: '1d4' }).first(),
    ).toBeVisible();
    await expect(dialog.locator('input[name="formula"]')).toHaveValue('beaucoup');
    expect(await effects(gm.page, 'afflicted')).toEqual([]);
    await dialog.locator('input[name="formula"]').fill('1d6');
    await dialog.locator('[data-action="add"]').click();
    await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted [1d6 vital]']);
    await expect(dialog).toHaveCount(0);

    if (!(await hud.locator('[data-status-id="depleted"]').isVisible())) {
      hud = await openPalette(page);
    }
    await hud.locator('[data-status-id="depleted"]').click({ button: 'right' });
    await dialog.locator('input[name="power"]').fill('Pouvoir d’essai');
    await dialog.locator('[data-action="add"]').click();
    await expect.poll(() => effects(gm.page, 'depleted')).toEqual(['Depleted [Pouvoir d’essai]']);
    await expect
      .poll(() =>
        gm.page.evaluate((name) => {
          const effect = game.actors
            .getName(name)
            .effects.find((effect: any) => effect.statuses.has('depleted'));
          return effect.getFlag('core', 'overlay') as boolean;
        }, WORLD.character),
      )
      .toBe(true);
    await expect(dialog).toHaveCount(0);

    await page.evaluate(() => canvas.tokens.hud.close());
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      const ids = actor.effects.map((effect: any) => effect.id);
      await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
    }, WORLD.character);
    await settled(gm.page, player.page);
  }
  expect(await messages(gm.page)).toBe(0);
});

test('pendant une rencontre, un clic pose l’état sans fenêtre ; les états à valeur ne demandent qu’elle', async ({
  gm,
  player,
}) => {
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(gm.page, FOE);
  const simple = ['determined', 'stunned', 'slowed'];
  const valued = {
    afflicted: ['formula', 'damageType'],
    enhanced: ['amount', 'attribute'],
    diminished: ['amount', 'attribute'],
    depleted: ['power'],
  };
  for (const { page } of [player, gm]) {
    const sheet = await openSheet(page, 'effects');
    const dialog = valueDialog(page);
    for (const status of simple) {
      for (const posed of [1, 0]) {
        await condition(sheet, status).click();
        await expect.poll(async () => (await effects(gm.page, status)).length).toBe(posed);
      }
    }
    await settled(page);
    await expect(dialog).toHaveCount(0);
    for (const [status, asked] of Object.entries(valued)) {
      await condition(sheet, status).click();
      await expect(dialog).toBeVisible();
      const fields = await dialog
        .locator('.ces-state-value [name]')
        .evaluateAll((fields) => fields.map((field) => field.getAttribute('name')));
      expect(fields).toEqual(asked);
      await dialog.locator('[data-action="cancel"]').click();
      await expect(dialog).toHaveCount(0);
    }
    await closeSheet(page);

    const hud = await openPalette(page);
    for (const status of simple) {
      for (const posed of [1, 0]) {
        await hud.locator(`.status-effects [data-status-id="${status}"]`).click();
        await expect.poll(async () => (await effects(gm.page, status)).length).toBe(posed);
      }
    }
    await settled(page);
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => canvas.tokens.hud.close());
  }
});

test('un monde qui a gardé l’ancien réglage de fin s’ouvre sans erreur', async ({ gm }) => {
  const key = `${MODULE_ID}.askEnd`;
  await gm.page.evaluate((key) => Setting.create({ key, value: 'false' }), key);
  await reload(gm.page);
  const state = await gm.page.evaluate(
    ({ id, key }) => ({
      stored: game.settings.storage.get('world').some((setting: any) => setting.key === key),
      ready: !!game.modules.get(id).api,
    }),
    { id: MODULE_ID, key },
  );
  expect(state).toEqual({ stored: true, ready: true });
  await gm.page.evaluate(async (key) => {
    const settings = game.settings.storage.get('world');
    await settings.find((setting: any) => setting.key === key).delete();
  }, key);
});

test('API : un module ouvre la même fenêtre, ou garde son clic', async ({ gm, player }) => {
  type Asked = { status: string; options?: { overlay?: boolean }; name?: string };
  /** Lance le geste sans attendre la fenêtre ; `answer` attend ce qu'il rend. */
  const manage = (page: Page, asked: Asked) =>
    page.evaluate(
      ({ id, character, status, options, name }) => {
        const actor = game.actors.getName(name ?? character);
        (globalThis as any).__managed = game.modules
          .get(id)
          .api.states.manage(actor, status, options);
      },
      { ...names, ...asked },
    );
  const answer = (page: Page) =>
    page.evaluate(async () => (await (globalThis as any).__managed) as boolean);

  for (const { page } of [player, gm]) {
    const dialog = valueDialog(page);

    // Annulé : le geste est pris quand même.
    await manage(page, { status: 'enhanced' });
    await dialog.locator('[data-action="cancel"]').click();
    expect(await answer(page)).toBe(true);
    await expect(dialog).toHaveCount(0);
    expect(await effects(gm.page, 'enhanced')).toEqual([]);

    for (const overlay of [false, true]) {
      await manage(page, { status: 'enhanced', ...(overlay && { options: { overlay } }) });
      await dialog.locator('input[name="amount"]').fill('2');
      await dialog.locator('select[name="attribute"]').selectOption('spd');
      await dialog.locator('[data-action="add"]').click();
      expect(await answer(page)).toBe(true);
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => effects(gm.page, 'enhanced')).toEqual(['Enhanced [+2 Speed]']);
      await expect
        .poll(() =>
          gm.page.evaluate((name) => {
            const effect = game.actors
              .getName(name)
              .effects.find((effect: any) => effect.statuses.has('enhanced'));
            return !!effect.getFlag('core', 'overlay');
          }, WORLD.character),
        )
        .toBe(overlay);

      // Déjà posé : la même fenêtre propose de le retirer.
      await manage(page, { status: 'enhanced' });
      await dialog.locator('[data-action="remove"]').click();
      expect(await answer(page)).toBe(true);
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => effects(gm.page, 'enhanced')).toEqual([]);
    }

    // Rien à demander : état sans valeur, ou que le socle ne connaît pas.
    for (const status of ['prone', 'slowed', 'etat-inconnu']) {
      await manage(page, { status });
      expect(await answer(page)).toBe(false);
    }
    expect(await effects(gm.page, 'slowed')).toEqual([]);
    await expect(dialog).toHaveCount(0);
  }

  // Le personnage d'un autre.
  await manage(player.page, { status: 'enhanced', name: WORLD.adversary });
  expect(await answer(player.page)).toBe(false);

  await setSheet(gm.page, false);
  await settled(gm.page, player.page);
  await manage(player.page, { status: 'enhanced' });
  expect(await answer(player.page)).toBe(false);
  await expect(valueDialog(player.page)).toHaveCount(0);
  expect(await messages(gm.page)).toBe(0);
});

test('les actions impossibles sont grisées avec leur raison, et suivent les états', async ({
  gm,
  player,
}) => {
  const uuids = (await gm.page.evaluate(async ({ id, character }) => {
    const actor = game.actors.getName(character);
    const documents = await game.packs.get(`${id}.actions`).getDocuments();
    await actor.createEmbeddedDocuments('Item', [
      // Celles d'une surge ne sont données qu'à qui l'a.
      ...documents
        .filter((document: any) => !document.flags[id].surge)
        .map((document: any) => document.toObject()),
      { name: 'Action d’essai', type: 'action', system: { id: 'action-d-essai' } },
    ]);
    return Object.fromEntries([...actor.items].map((item: any) => [item.system.id, item.uuid]));
  }, names)) as Record<string, string>;
  await settled(gm.page, player.page);

  const pages = [gm.page, player.page];
  const sheets: Locator[] = [];
  for (const page of pages) sheets.push(await openSheet(page, 'actions'));
  const entry = (sheet: Locator, action: string) =>
    sheet.locator(`.item[data-item-uuid="${uuids[action]}"]`);
  const greyed = (sheet: Locator) =>
    sheet
      .locator('.ces-unusable')
      .evaluateAll((entries) => entries.map((entry) => (entry as HTMLElement).dataset.itemUuid));
  const expectGreyed = async (...actions: string[]) => {
    const wanted = actions.map((action) => uuids[action]).sort();
    for (const sheet of sheets) {
      await expect.poll(async () => (await greyed(sheet)).sort()).toEqual(wanted);
    }
  };

  await expectGreyed('ces-stand-up', 'ces-regain-consciousness', 'ces-treat-medicine');
  for (const sheet of sheets) {
    const standUp = entry(sheet, 'ces-stand-up');
    expect(
      Number(
        await standUp
          .locator('> .details')
          .evaluate((element) => getComputedStyle(element).opacity),
      ),
    ).toBeLessThan(1);
    await standUp.locator('[data-action="use-item"]').hover();
    await expect(sheet.page().locator('#tooltip')).toContainText('Prone');
  }

  await toggle(gm.page, 'prone');
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.skills.med.rank': 1 }),
    WORLD.character,
  );
  await expectGreyed('ces-regain-consciousness');

  // Inconscient : seule l'action qui permet d'en sortir reste.
  await toggle(gm.page, 'unconscious');
  await expectGreyed('ces-stand-up', 'ces-treat-medicine', 'ces-reinfuse', 'action-d-essai');

  await setSheet(gm.page, false);
  await expectGreyed();
  expect(await messages(gm.page)).toBe(0);
});

const storedSpeed = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    const { override, bonus } = actor._source.system.movement.walk.rate;
    return { override, bonus, value: actor.system.movement.walk.rate.value };
  }, WORLD.character);

test('la vitesse modifiée est signalée ; sa fenêtre part de la vitesse d’avant les états', async ({
  gm,
  player,
}) => {
  for (const { page } of [player, gm]) {
    await gm.page.evaluate(async (name) => {
      const rate = 'system.movement.walk.rate';
      await game.actors
        .getName(name)
        .update({ [`${rate}.override`]: null, [`${rate}.useOverride`]: false });
    }, WORLD.character);
    await speedRule(gm.page, 'manual');
    const sheet = await openSheet(page);
    const speed = sheet.locator('.derived-stat.movement .container');
    const value = speed.locator('.value');

    // En manuel, Slowed ne change pas ce que montre la fiche.
    await toggle(gm.page, 'slowed');
    await settled(gm.page, page);
    await expect(value).toHaveText('25');
    await expect(speed).not.toHaveClass(/ces-modified/);

    await speedRule(gm.page, 'auto');
    await expect(value).toHaveText('13');
    await expect(speed).toHaveClass(/ces-modified/);
    await expect(speed.locator('.ces-modified-icon')).toHaveCount(1);
    await speed.hover();
    await expect(page.locator('#tooltip')).toContainText('Slowed');
    await expect(page.locator('#tooltip')).toContainText('25');

    // La fenêtre du système : la vitesse d'avant les états, enregistrée telle quelle.
    await sheet.locator('[data-action="configure-movement-rate"]').click();
    const dialog = page.locator('.configure-movement-rate');
    await expect(dialog.locator('input[name="walk.value"]')).toHaveValue('25');
    await dialog.locator('select[name="walk.mode"]').selectOption('override');
    await expect(dialog.locator('input[name="walk.value"]')).toBeEditable();
    await expect(dialog.locator('input[name="walk.value"]')).toHaveValue('25');
    await dialog.locator('[data-action="update-movement"]').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => storedSpeed(gm.page)).toEqual({ override: 25, bonus: 0, value: 13 });

    // Tout à 0 : la fiche du système ne montrerait rien.
    await toggle(gm.page, 'restrained');
    await expect(value).toHaveText('0');
    await toggle(gm.page, 'restrained', false);
    await toggle(gm.page, 'slowed', false);
    await expect(value).toHaveText('25');
    await expect(speed).not.toHaveClass(/ces-modified/);

    // Le bonus d'un effet (−5 après s'être relevé) est signalé, et la fenêtre ne l'enregistre pas.
    const id = await gm.page.evaluate(async (name) => {
      const [effect] = await game.actors.getName(name).createEmbeddedDocuments('ActiveEffect', [
        {
          name: 'Relevé',
          changes: [{ key: 'system.movement.walk.rate.bonus', mode: 2, value: '-5' }],
        },
      ]);
      return effect.id as string;
    }, WORLD.character);
    await expect(value).toHaveText('20');
    await expect(speed).toHaveClass(/ces-modified/);
    await sheet.locator('[data-action="configure-movement-rate"]').click();
    await expect(dialog.locator('input[name="walk.value"]')).toHaveValue('25');
    await dialog.locator('[data-action="update-movement"]').click();
    await expect(dialog).toHaveCount(0);
    await settled(page, gm.page);
    expect(await storedSpeed(gm.page)).toEqual({ override: 25, bonus: 0, value: 20 });
    await gm.page.evaluate(({ name, id }) => game.actors.getName(name).effects.get(id).delete(), {
      name: WORLD.character,
      id,
    });
    await expect(value).toHaveText('25');
    await closeSheet(page);
  }
});

test('réglage coupé : la fiche et la palette du système, tels quels', async ({ gm, player }) => {
  await setSheet(gm.page, false);
  await settled(gm.page, player.page);
  for (const { page } of [player, gm]) {
    const dialog = valueDialog(page);
    const sheet = await openSheet(page, 'effects');
    await condition(sheet, 'afflicted').click();
    await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted']);
    await condition(sheet, 'afflicted').click();
    await expect.poll(() => effects(gm.page, 'afflicted')).toEqual([]);
    await closeSheet(page);

    const hud = await openPalette(page);
    await hud.locator('[data-status-id="afflicted"]').click();
    await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted']);
    await toggle(gm.page, 'afflicted', false);
    await settled(page, gm.page);
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => canvas.tokens.hud.close());
  }

  // Greffes coupées, mais vitesse nette en auto : la fenêtre « vitesse » du système n'enregistre pas la vitesse réduite.
  await gm.page.evaluate(async (name) => {
    const rate = 'system.movement.walk.rate';
    await game.actors
      .getName(name)
      .update({ [`${rate}.override`]: 30, [`${rate}.useOverride`]: true });
  }, WORLD.character);
  await speedRule(gm.page, 'auto');
  await toggle(gm.page, 'slowed');
  const sheet = await openSheet(gm.page);
  const speed = sheet.locator('.derived-stat.movement .container');
  await expect(speed.locator('.value')).toHaveText('15');
  await expect(speed).not.toHaveClass(/ces-modified/);
  await sheet.locator('[data-action="configure-movement-rate"]').click();
  const rates = gm.page.locator('.configure-movement-rate');
  await expect(rates.locator('input[name="walk.value"]')).toHaveValue('30');
  await rates.locator('[data-action="update-movement"]').click();
  await expect(rates).toHaveCount(0);
  await settled(gm.page, player.page);
  expect(await storedSpeed(gm.page)).toEqual({ override: 30, bonus: 0, value: 15 });
  await closeSheet(gm.page);
});

test('en propriété limitée, la fiche ne dit ni ce qui change la vitesse ni pourquoi une action est grisée', async ({
  gm,
  player,
}) => {
  await speedRule(gm.page, 'auto');
  await toggle(gm.page, 'slowed');
  await gm.page.evaluate(async ({ character, player }) => {
    const actor = game.actors.getName(character);
    const user = game.users.getName(player);
    await actor.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED });
  }, WORLD);
  await settled(gm.page, player.page);
  const sheet = await openSheet(player.page);
  await expect(sheet).toBeVisible();
  await settled(player.page);
  await expect(sheet.locator('.ces-modified')).toHaveCount(0);
  await expect(sheet.locator('.ces-unusable')).toHaveCount(0);
  await closeSheet(player.page);
});

test.describe('une greffe en erreur', () => {
  test.use({ knownErrors: ['| sheet, '] });

  test('n’arrête aucune règle', async ({ gm, player }) => {
    await gm.page.evaluate(
      (id) =>
        game.settings.set(id, 'automation', {
          default: 'manual',
          rules: { 'health.zero': 'auto' },
        }),
      MODULE_ID,
    );
    for (const { page } of [gm, player]) {
      await page.evaluate((name) => {
        // Une fiche d'une autre forme : les greffes échouent à chaque dessin.
        const { sheet } = game.actors.getName(name);
        Hooks.callAll('renderActorSheetV2', { actor: sheet.actor, element: null });
      }, WORLD.character);
    }
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.resources.hea.value': 5 });
      await actor.update({ 'system.resources.hea.value': 0 });
    }, WORLD.character);
    await expect.poll(() => effects(player.page, 'unconscious')).toEqual(['Unconscious']);
  });
});

const injuries = (page: Page) =>
  page.evaluate(() =>
    game.messages.contents
      .filter((message: any) => message.flags['cosmere-rpg']?.message?.type === 'injury')
      .map((message: any) => {
        const { details, roll } = message.flags['cosmere-rpg'].injury;
        return {
          type: details.flags['cosmere-rpg']['injury-data'].type as string,
          total: roll.total as number,
          ours: !!message.flags['cosmere-enhanced-system'],
        };
      }),
  );

test('sans le Handbook, pas de bouton de Shardblade', async ({ gm }) => {
  const sheet = await openSheet(gm.page);
  await expect(sheet.locator('[data-action="roll-injury"]')).toHaveCount(1);
  await expect(sheet.locator('.ces-shardblade')).toHaveCount(0);
});

test(
  'blessure de Shardblade depuis la fiche : la carte du système, que sa flèche applique',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    for (const { page } of [player, gm]) {
      await gm.page.evaluate(async (name) => {
        const actor = game.actors.getName(name);
        const ids = actor.items.filter((item: any) => item.type === 'injury').map((i: any) => i.id);
        await actor.deleteEmbeddedDocuments('Item', ids);
        await ChatMessage.deleteDocuments([], { deleteAll: true });
      }, WORLD.character);
      await settled(gm.page, page);
      const sheet = await openSheet(page);
      const button = sheet.locator('.ces-shardblade');
      await expect(button).toHaveCount(1);
      // 20 au dé, sans la déflexion : une plaie.
      await page.evaluate(() => (CONFIG.Dice.randomUniform = () => 0.01));
      await button.click();
      await expect
        .poll(() => injuries(gm.page))
        .toEqual([{ type: 'flesh_wound', total: 20, ours: false }]);

      // Un changement de santé redessine la fiche : un seul bouton.
      await gm.page.evaluate((name) => {
        const actor = game.actors.getName(name);
        const { value } = actor.system.resources.hea;
        return actor.update({ 'system.resources.hea.value': value - 1 });
      }, WORLD.character);
      await settled(gm.page, page);
      await expect(button).toHaveCount(1);
      await closeSheet(page);

      await page.evaluate(() => {
        ui.sidebar.toggleExpanded(true);
        ui.sidebar.changeTab('chat', 'primary');
      });
      await page.locator('#chat [data-action="apply"]').first().click();
      await expect
        .poll(() =>
          gm.page.evaluate(
            (name) =>
              game.actors.getName(name).items.filter((item: any) => item.type === 'injury').length,
            WORLD.character,
          ),
        )
        .toBe(1);
    }
  },
);
