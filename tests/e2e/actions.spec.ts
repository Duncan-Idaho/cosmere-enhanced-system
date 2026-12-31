// Les actions du pack (se relever, reprendre conscience, soigner) et le traitement général de `action.use` : données par
// le pack d'actions de base, utilisées à la souris depuis la fiche, en manuel puis en auto, par le joueur et le MJ.
import type { Page } from '@playwright/test';
import { record, seat, stopRecording, taken } from './combat';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

const IDS = ['ces-regain-consciousness', 'ces-stand-up', 'ces-treat-medicine'];

const names = { id: MODULE_ID, ...WORLD };

const automate = (gm: Page, mode: 'manual' | 'auto') =>
  gm.evaluate(({ id, mode }) => game.settings.set(id, 'automation', { default: mode, rules: {} }), {
    id: MODULE_ID,
    mode,
  });

const setChoice = (gm: Page, key: string, value: string | boolean) =>
  gm.evaluate(({ id, key, value }) => game.settings.set(id, key, value), {
    id: MODULE_ID,
    key,
    value,
  });

const actionIds = (page: Page, name: string = WORLD.character) =>
  page.evaluate(
    (name) =>
      [...game.actors.getName(name).items]
        .map((item: any) => item.system.id as string)
        .filter((id) => id.startsWith('ces-'))
        .sort(),
    name,
  );

/** Glisse « Basic Actions Pack » du compendium du système sur la fiche, à la souris. */
async function dragBasicActions(page: Page) {
  const { pack, id, sheetId } = await page.evaluate(async (character) => {
    const system = game.packs.filter((pack: any) => pack.metadata.packageName === 'cosmere-rpg');
    for (const pack of system) {
      const entry = (await pack.getIndex({ fields: ['system.id'] })).find(
        (entry: any) => entry.system?.id === 'basic-actions-pack',
      );
      if (!entry) continue;
      const { sheet } = game.actors.getName(character);
      await sheet.render(true);
      sheet.setPosition({ left: 0, top: 0 });
      return {
        pack: pack.collection as string,
        id: entry._id as string,
        sheetId: sheet.id as string,
      };
    }
    throw new Error('basic actions pack introuvable');
  }, WORLD.character);
  await page.evaluate((pack) => game.packs.get(pack).render(true), pack);
  const entry = page.locator(`.application:not(#compendium) [data-entry-id="${id}"]`);
  await expect(entry).toBeVisible();
  await page.evaluate(() => {
    for (const app of foundry.applications.instances.values()) {
      if (app.constructor.name.includes('Compendium') && app.id !== 'compendium') {
        app.setPosition({ left: 950, top: 20 });
      }
    }
  });
  await entry.dragTo(page.locator(`[id="${sheetId}"]`));
}

/** Le bouton d'usage d'une action sur la fiche, cliqué à la souris ; puis les fenêtres du système, validées. */
async function use(page: Page, systemId: string, character: string = WORLD.character) {
  const { sheetId, uuid } = await page.evaluate(
    async ({ character, systemId }) => {
      const actor = game.actors.getName(character);
      await actor.sheet.render(true);
      const item = [...actor.items].find((item: any) => item.system.id === systemId) as any;
      return { sheetId: actor.sheet.id as string, uuid: item.uuid as string };
    },
    { character, systemId },
  );
  const sheet = page.locator(`[id="${sheetId}"]`);
  await sheet.locator('nav [data-tab="actions"]').first().click();
  await sheet.locator(`[data-item-uuid="${uuid}"] [data-action="use-item"]`).first().click();
}

/** Les actions du pack, ajoutées par l'API : pour les essais qui ne jouent pas le glisser. */
const giveActions = (gm: Page, extra: object[] = []) =>
  gm.evaluate(
    async ({ id, character, extra }) => {
      const documents = await game.packs.get(`${id}.actions`).getDocuments();
      const items = documents.map((document: any) => document.toObject());
      await game.actors.getName(character).createEmbeddedDocuments('Item', [...items, ...extra]);
    },
    { id: MODULE_ID, character: WORLD.character, extra },
  );

const read = (page: Page, name: string = WORLD.character) =>
  page.evaluate(
    ({ id, name }) => {
      const actor = game.actors.getName(name);
      return {
        states: [...actor.statuses].sort() as string[],
        speed: actor.system.movement.walk.rate.value as number,
        focus: actor.system.resources.foc.value as number,
        messages: game.messages.size as number,
        ours: game.messages.contents.filter((message: any) => message.flags[id]).length,
      };
    },
    { id: MODULE_ID, name },
  );

const state = (gm: Page, status: string, active = true) =>
  gm.evaluate(
    ({ character, status, active }) =>
      game.actors.getName(character).toggleStatusEffect(status, { active }),
    { character: WORLD.character, status, active },
  );

const warnings = (page: Page) =>
  page.locator('#notifications .warning, #notifications .notification.warning');

test('le pack d’actions de base donne aussi les trois actions, et les garde sans doublon', async ({
  gm,
  player,
}) => {
  await dragBasicActions(gm.page);
  await expect.poll(() => actionIds(gm.page)).toEqual(IDS);
  await settled(gm.page, player.page);
  expect(await actionIds(player.page)).toEqual(IDS);
  await dragBasicActions(gm.page);
  await settled(gm.page, player.page);
  expect(await actionIds(gm.page)).toEqual(IDS);
});

test('en manuel : une carte du système, rien d’autre ; refusée debout, ou sans rang', async ({
  gm,
  player,
}) => {
  await giveActions(gm.page);
  await settled(gm.page, player.page);

  await use(player.page, 'ces-stand-up');
  await expect(warnings(player.page).filter({ hasText: 'Prone' })).toBeVisible();
  await settled(gm.page, player.page);
  expect((await read(gm.page)).messages).toBe(0);

  await use(player.page, 'ces-treat-medicine');
  await expect(warnings(player.page).filter({ hasText: 'Medicine' })).toBeVisible();
  await settled(gm.page, player.page);
  expect((await read(gm.page)).messages).toBe(0);

  await state(gm.page, 'prone');
  await settled(gm.page, player.page);
  const before = await read(gm.page);
  await use(player.page, 'ces-stand-up');
  await expect.poll(async () => (await read(gm.page)).messages).toBe(1);
  await settled(gm.page, player.page);
  const after = await read(gm.page);
  expect(after).toEqual({ ...before, messages: 1 });
  expect(after.ours).toBe(0);
  // L'action reste sur la fiche.
  expect(await actionIds(player.page)).toEqual(expect.arrayContaining(IDS));
});

test('en auto : se relever retire Prone, −5 jusqu’au prochain tour en combat seulement', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await giveActions(gm.page);
  await settled(gm.page, player.page);
  const full = (await read(gm.page)).speed;

  await state(gm.page, 'prone');
  await settled(gm.page, player.page);
  await use(player.page, 'ces-stand-up');
  await expect.poll(async () => (await read(gm.page)).states).toEqual([]);
  await settled(gm.page, player.page);
  expect((await read(gm.page)).speed).toBe(full);

  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, WORLD.character);
  await state(gm.page, 'prone');
  await settled(gm.page, player.page);
  await use(player.page, 'ces-stand-up');
  await expect.poll(async () => (await read(gm.page)).speed).toBe(full - 5);
  await combat.wait();
  expect((await read(player.page)).speed).toBe(full - 5);
  expect((await read(gm.page)).states).toEqual([]);

  await combat.nextRound();
  await combat.activate(player.page, WORLD.character);
  await expect.poll(async () => (await read(gm.page)).speed).toBe(full);
  expect((await read(player.page)).speed).toBe(full);
  expect((await read(gm.page)).ours).toBe(0);
});

const health = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.hea.value as number,
    WORLD.character,
  );

test('en auto : reprendre conscience à 0 rend 1 de santé et laisse au sol ; soigner passe par le jet du système', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await giveActions(gm.page);
  await gm.page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .update({ 'system.skills.med.rank': 1, 'system.resources.foc.value': 4 }),
    WORLD.character,
  );
  await state(gm.page, 'unconscious');
  await state(gm.page, 'prone');
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 0 }),
    WORLD.character,
  );
  await settled(gm.page, player.page);
  // La seule action qu'un Unconscious peut faire ici : le socle ne la refuse pas.
  expect(
    await player.page.evaluate(({ id, character }) => {
      const actor = game.actors.getName(character);
      const item = [...actor.items].find(
        (item: any) => item.system.id === 'ces-regain-consciousness',
      ) as any;
      return game.modules.get(id).api.usable(actor, item).allowed as boolean;
    }, names),
  ).toBe(true);
  await player.page.evaluate((id) => {
    Hooks.on(`${id}.stateChange`, (change: any) => {
      if (change.status === 'unconscious' && change.undo) (globalThis as any).cesUndo = change.undo;
    });
  }, MODULE_ID);
  await record(player.page);
  try {
    await use(player.page, 'ces-regain-consciousness');
    await expect.poll(async () => (await read(gm.page)).states).toEqual(['prone']);
    await expect.poll(async () => (await read(player.page)).states).toEqual(['prone']);
    await expect.poll(() => health(gm.page)).toBe(1);
    await settled(gm.page, player.page);
    // Le passage de 0 à 1 ne fait pas jouer `health.recover` une seconde fois.
    expect((await taken(player.page)).filter((line) => line.includes('health.recover'))).toEqual(
      [],
    );
  } finally {
    await stopRecording(player.page);
  }
  // Annuler rend l'état et la santé d'avant.
  await player.page.evaluate(
    (id) => game.modules.get(id).api.states.restore((globalThis as any).cesUndo),
    MODULE_ID,
  );
  await expect.poll(async () => (await read(gm.page)).states).toEqual(['prone', 'unconscious']);
  await expect.poll(() => health(gm.page)).toBe(0);
  // Et reprendre de nouveau : la santé revient à 1.
  await use(player.page, 'ces-regain-consciousness');
  await expect.poll(async () => (await read(gm.page)).states).toEqual(['prone']);
  await expect.poll(() => health(gm.page)).toBe(1);

  // Au-dessus de 0, la santé n'est pas touchée.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 7 }),
    WORLD.character,
  );
  await state(gm.page, 'unconscious');
  await settled(gm.page, player.page);
  await use(player.page, 'ces-regain-consciousness');
  await expect.poll(async () => (await read(gm.page)).states).toEqual(['prone']);
  await settled(gm.page, player.page);
  expect(await health(gm.page)).toBe(7);

  const before = await read(gm.page);
  await use(player.page, 'ces-treat-medicine');
  const dialogs = player.page.locator(
    'dialog.application, .application.dialog, .roll-configuration',
  );
  await expect
    .poll(
      async () => {
        if (await dialogs.count()) {
          await dialogs
            .last()
            .locator('button[type="submit"], button[data-action="submit"], button.default')
            .first()
            .click();
        }
        return (await read(gm.page)).messages;
      },
      { timeout: 30_000 },
    )
    .toBe(before.messages + 1);
  await settled(gm.page, player.page);
  await expect.poll(async () => (await read(gm.page)).focus).toBe(before.focus - 2);
  expect((await read(gm.page)).ours).toBe(0);
});

test('en auto : Brace, action du système, pose Braced à la souris', async ({ gm, player }) => {
  await automate(gm.page, 'auto');
  await giveActions(gm.page, [
    {
      name: 'Brace',
      type: 'action',
      system: { id: 'brace', activation: { type: 'utility', cost: { type: 'act', value: 1 } } },
    },
  ]);
  await settled(gm.page, player.page);
  await use(player.page, 'brace');
  await expect.poll(async () => (await read(gm.page)).states).toEqual(['braced']);
  await expect.poll(async () => (await read(player.page)).states).toEqual(['braced']);
});

test(
  'un monde repris annonce les états du catalogue sans les poser ; un monde neuf en auto les pose',
  { tag: '@rule' },
  async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    // Ce que la migration choisit quand elle a mis `action.use` en auto.
    await setChoice(gm.page, 'catalogApply', 'announce');
    await giveActions(gm.page, [
      {
        name: 'Du module',
        type: 'action',
        system: { id: 'ces-banc-pose', activation: { type: 'utility', cost: { type: 'act' } } },
      },
    ]);
    await record(player.page);
    try {
      await settled(gm.page, player.page);
      await use(player.page, 'ces-banc-pose');
      await expect.poll(async () => (await read(gm.page)).messages).toBe(1);
      await settled(gm.page, player.page);
      await expect
        .poll(() => taken(player.page))
        .toEqual([`rule action.use due ${WORLD.character}`]);
      expect((await read(gm.page)).states).toEqual([]);
      // Ce qui est écrit sur l'objet suit toujours la règle.
      await state(gm.page, 'prone');
      await settled(gm.page, player.page);
      await use(player.page, 'ces-stand-up');
      await expect.poll(async () => (await read(gm.page)).states).toEqual([]);

      await setChoice(gm.page, 'catalogApply', 'rule');
      await settled(gm.page, player.page);
      await use(player.page, 'ces-banc-pose');
      await expect.poll(async () => (await read(gm.page)).states).toEqual(['determined']);
    } finally {
      await stopRecording(player.page);
    }
  },
);

test('les actions et le malus d’un module d’origine sont repris', async ({ gm, player }) => {
  await gm.page.evaluate(async ({ id, character }) => {
    const actor = game.actors.getName(character);
    const old = (system: string, _id: string) => ({
      _id,
      name: system,
      type: 'action',
      system: { id: system, activation: { type: 'utility', cost: { type: 'fre' } } },
    });
    await actor.createEmbeddedDocuments(
      'Item',
      [old('cac-stand-up', 'cacStandUpAction'), old('cac-treat-medicine', 'cacTreatMedicine')],
      { keepId: true },
    );
    await (globalThis as any).Macro.create({
      name: 'ancienne',
      type: 'script',
      command: "fromUuid('Compendium.cosmere-advanced-cards.actions.Item.cacStandUpAction')",
    });
    const scene = game.scenes.active;
    const combat = await Combat.create({ scene: scene.id, active: true });
    const token = scene.tokens.getName(character);
    const [combatant] = await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combatant.update({ 'flags.cosmere-advanced-encounters.standUpSpeedPenalty': 5 });
    await combat.startCombat();
    await game.settings.set(id, 'formatVersion', 6);
  }, names);
  const full = (await read(gm.page)).speed;
  await reload(gm.page);
  await expect.poll(() => actionIds(gm.page)).toEqual(['ces-stand-up', 'ces-treat-medicine']);
  await expect.poll(async () => (await read(gm.page)).speed).toBe(full - 5);
  await settled(gm.page, player.page);
  expect(
    await gm.page.evaluate((id) => {
      const actor = game.actors.getName('Personnage d’essai');
      const item = actor.items.get('cacStandUpAction');
      return {
        requires: item.flags[id].action.requires.has,
        effects: item.effects.size,
        macro: game.macros.getName('ancienne').command,
        flag:
          game.combat.combatants.contents[0].flags['cosmere-advanced-encounters']
            ?.standUpSpeedPenalty ?? null,
      };
    }, MODULE_ID),
  ).toEqual({
    requires: ['prone'],
    effects: 1,
    macro: "fromUuid('Compendium.cosmere-enhanced-system.actions.Item.cesStandUpAction')",
    flag: null,
  });

  // Une migration interrompue au milieu : l'action a déjà ses effets mais encore son ancien identifiant, et le malus
  // est posé sans que le drapeau du combattant soit retiré. La reprise finit le travail, sans rien doubler.
  await gm.page.evaluate(async (id) => {
    const actor = game.actors.getName('Personnage d’essai');
    await actor.items.get('cacStandUpAction').update({ 'system.id': 'cac-stand-up' });
    await game.combat.combatants.contents[0].update({
      'flags.cosmere-advanced-encounters.standUpSpeedPenalty': 5,
    });
    await game.settings.set(id, 'formatVersion', 6);
  }, MODULE_ID);
  await reload(gm.page);
  await expect.poll(() => actionIds(gm.page)).toEqual(['ces-stand-up', 'ces-treat-medicine']);
  await expect
    .poll(() =>
      gm.page.evaluate(
        () =>
          game.combat.combatants.contents[0].flags['cosmere-advanced-encounters']
            ?.standUpSpeedPenalty ?? null,
      ),
    )
    .toBeNull();
  await settled(gm.page, player.page);
  expect((await read(gm.page)).speed).toBe(full - 5);
  expect(
    await gm.page.evaluate(
      () => game.actors.getName('Personnage d’essai').items.get('cacStandUpAction').effects.size,
    ),
  ).toBe(1);
  await gm.page.evaluate(() => game.macros.getName('ancienne').delete());
});

test('le MJ ajoute les actions à tous, depuis les réglages, sans doublon', async ({
  gm,
  player,
}) => {
  const { page } = gm;
  await page.locator('#sidebar [data-tab="settings"]').first().click();
  await page.locator('#settings button[data-app="configure"]').click();
  const configuration = page.locator('#settings-config');
  await configuration.locator(`[data-tab="${MODULE_ID}"]`).first().click();
  const open = async () => {
    await configuration.locator(`button[data-key="${MODULE_ID}.addActions"]`).click();
    return page.locator('dialog.application').last();
  };
  const all = async () => [
    await actionIds(page),
    await actionIds(page, WORLD.adversary),
    await actionIds(page, WORLD.ally),
  ];

  await (await open()).locator('button[data-action="no"]').click();
  await settled(page);
  expect(await all()).toEqual([[], [], []]);

  for (let turn = 0; turn < 2; turn++) {
    await (await open()).locator('button[data-action="yes"]').click();
    await expect.poll(all).toEqual([IDS, IDS, IDS]);
    await settled(page, player.page);
    expect(await all()).toEqual([IDS, IDS, IDS]);
  }
});

test('une action qu’un état interdit : utilisable par défaut, refusée par le réglage', async ({
  gm,
  player,
}) => {
  await giveActions(gm.page, [
    { name: 'Action d’essai', type: 'action', system: { id: 'action-d-essai' } },
  ]);
  await state(gm.page, 'unconscious');
  await settled(gm.page, player.page);

  await use(player.page, 'action-d-essai');
  await expect.poll(async () => (await read(gm.page)).messages).toBe(1);
  await settled(gm.page, player.page);

  await setChoice(gm.page, 'refuseForbidden', true);
  await settled(gm.page, player.page);
  await use(player.page, 'action-d-essai');
  await expect(warnings(player.page).filter({ hasText: 'Unconscious' })).toBeVisible();
  await settled(gm.page, player.page);
  expect((await read(gm.page)).messages).toBe(1);

  // Ce que l'état laisse permis le reste.
  await use(player.page, 'ces-regain-consciousness');
  await expect.poll(async () => (await read(gm.page)).messages).toBe(2);
});

/** Une action fictive, décrite par son seul drapeau, qui coûte 1 de concentration. */
const described = (id: string, action: object) => ({
  name: id,
  type: 'action',
  system: {
    id,
    activation: {
      type: 'utility',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'foc',
          value: { min: 1, max: 1, actual: 1 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ],
    },
  },
  flags: { [MODULE_ID]: { action } },
});

const foeState = (gm: Page, status: string, active = true) =>
  gm.evaluate(
    ({ name, status, active }) => game.actors.getName(name).toggleStatusEffect(status, { active }),
    { name: WORLD.adversary, status, active },
  );

/** Vise exactement ces jetons, dans cette page. */
const aim = (page: Page, ...wanted: string[]) =>
  page.evaluate((wanted) => {
    for (const token of [...game.user.targets]) token.setTarget(false, { releaseOthers: false });
    for (const token of canvas.tokens.placeables) {
      if (wanted.includes(token.name)) token.setTarget(true, { releaseOthers: false });
    }
  }, wanted);

/** Utilise l'action et accepte la dépense que le système demande. */
async function spend(page: Page, systemId: string) {
  await use(page, systemId);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('décrites en données : condition de la cible, permise sous Unconscious, retour à la vie', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await setChoice(gm.page, 'refuseForbidden', true);
  await giveActions(gm.page, [
    described('essai-reveiller', {
      requires: { targets: { has: ['unconscious'] } },
      removes: [{ status: 'unconscious', from: 'targets' }],
    }),
    described('essai-permise', { allowedWhile: ['unconscious'] }),
    described('essai-ordinaire', {}),
    described('essai-ranimer', { offers: [{ rule: 'life.return' }] }),
    described('essai-ranimer-talent', { offers: [{ rule: 'life.return', talent: 'essai-don' }] }),
  ]);
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.foc.value': 4 }),
    WORLD.character,
  );
  await settled(gm.page, player.page);
  const focus = async () => (await read(gm.page)).focus;
  const start = await read(gm.page);
  expect(start.focus).toBe(4);

  // Sans cible, puis avec deux cibles dont une seule convient : refusée, rien n'est dépensé.
  await use(player.page, 'essai-reveiller');
  await expect(warnings(player.page).filter({ hasText: 'choose a target' })).toBeVisible();
  await foeState(gm.page, 'unconscious');
  await settled(gm.page, player.page);
  await aim(player.page, WORLD.adversary, WORLD.ally);
  await use(player.page, 'essai-reveiller');
  await expect(
    warnings(player.page).filter({ hasText: `${WORLD.ally} must be Unconscious` }),
  ).toBeVisible();
  await settled(gm.page, player.page);
  expect(await read(gm.page)).toEqual(start);
  expect((await read(gm.page, WORLD.adversary)).states).toEqual(['unconscious']);

  // La cible convient : l'état est retiré, sur un personnage que le joueur ne possède pas.
  await aim(player.page, WORLD.adversary);
  await spend(player.page, 'essai-reveiller');
  await expect.poll(async () => (await read(gm.page, WORLD.adversary)).states).toEqual([]);
  await expect.poll(focus).toBe(3);

  // Unconscious : seule l'action qui se dit permise passe.
  await state(gm.page, 'unconscious');
  await settled(gm.page, player.page);
  await use(player.page, 'essai-ordinaire');
  await expect(warnings(player.page).filter({ hasText: 'cannot do that' })).toBeVisible();
  await settled(gm.page, player.page);
  expect(await focus()).toBe(3);
  await spend(player.page, 'essai-permise');
  await expect.poll(focus).toBe(2);
  await state(gm.page, 'unconscious', false);

  // Retour à la vie : proposé pour une cible morte, et avec le talent quand l'action l'exige. L'annonce est
  // chez le MJ : le joueur n'a pas de droits sur la cible.
  await foeState(gm.page, 'dead');
  await settled(gm.page, player.page);
  await record(gm.page);
  try {
    await spend(player.page, 'essai-ranimer');
    await expect.poll(() => taken(gm.page)).toEqual([`rule life.return due ${WORLD.adversary}`]);
    await settled(gm.page, player.page);
    await spend(player.page, 'essai-ranimer-talent');
    await expect.poll(focus).toBe(0);
    await settled(gm.page, player.page);
    expect(await taken(gm.page)).toEqual([]);
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [
        { name: 'Don', type: 'talent', system: { id: 'essai-don' } },
      ]);
      await actor.update({ 'system.resources.foc.value': 1 });
    }, WORLD.character);
    await settled(gm.page, player.page);
    await spend(player.page, 'essai-ranimer-talent');
    await expect.poll(() => taken(gm.page)).toEqual([`rule life.return due ${WORLD.adversary}`]);
    // Proposé seulement : Dead reste.
    expect((await read(gm.page, WORLD.adversary)).states).toEqual(['dead']);
  } finally {
    await stopRecording(gm.page);
  }
});

test('les copies de « Réinfuser » déjà posées ne nomment plus le lien de spren (#115)', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(async (id) => {
    const documents = await game.packs.get(`${id}.actions`).getDocuments();
    const data = documents.find((each: any) => each.system.id === 'ces-reinfuse').toObject();
    const text = '<p>Tout, à la portée de votre lien de spren.</p>';
    data.system.description = { value: text, chat: text, short: text };
    const actor = game.actors.getName('Personnage d’essai');
    // Déjà là : `preCreateItem` ne retraduit pas une action renommée.
    data.name = 'Réinfuser';
    await actor.createEmbeddedDocuments('Item', [data]);
    await game.settings.set(id, 'formatVersion', 9);
  }, MODULE_ID);
  await reload(gm.page);
  const description = () =>
    player.page.evaluate(() => {
      const items = [...game.actors.getName('Personnage d’essai').items];
      const item = items.find((each: any) => each.system.id === 'ces-reinfuse') as any;
      return JSON.stringify(item.system.description);
    });
  await expect.poll(description).toContain('à 30 pieds au plus');
  await settled(gm.page, player.page);
  expect(await description()).not.toContain('spren');
});
