// Les actions que donne une surge (issue #95) : leur ajout d'office, et ce que chacune pose avec les vrais talents.
import type { Page } from '@playwright/test';
import { ALLY, FOE, HERO, seat } from './combat';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { ENCOUNTERS } from './modules';
import { BOOK, type BookItem, give } from './handbook';
import { answer, automate, idOf, invest, invested, REINFUSE, windowOf } from './upkeep';
import { MODULE_ID } from './world';

const FLIGHT = 'ces-gravitation-flight';
const LASH = 'ces-gravitation-lash-opponent';
const FULL = 'ces-adhesion-full-lashing';
const RIGID = 'ces-tension-rigid-clothing';
const DISGUISE = 'ces-illumination-disguising-another';

const POWER = { name: 'Gravitation (essai)', type: 'power', system: { id: 'grv' } };

const given = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.map(({ system }: any) => system.id as string)
        .filter((id: string) => /^ces-(gravitation|adhesion|tension|illumination)/.test(id ?? ''))
        .sort() as string[],
    name,
  );

const setGiven = (page: Page, on: boolean) =>
  page.evaluate(([id, on]) => game.settings.set(id, 'surgeActions', on), [MODULE_ID, on] as const);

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

const create = (page: Page, name: string, items: object[]) =>
  page.evaluate(
    ([name, items]) =>
      game.actors
        .getName(name)
        .createEmbeddedDocuments('Item', items)
        .then(() => undefined),
    [name, items] as const,
  );

test('la surge donne ses actions et les reprend ; une action supprimée exprès ne revient pas', async ({
  gm,
  player,
}) => {
  const all = async () => settled(player.page, gm.page);
  await create(player.page, HERO, [POWER]);
  await expect.poll(() => given(gm.page, HERO)).toEqual([FLIGHT, LASH]);
  await all();
  expect(await given(player.page, HERO)).toEqual([FLIGHT, LASH]);

  await remove(player.page, HERO, LASH);
  await all();
  expect(await given(gm.page, HERO)).toEqual([FLIGHT]);

  // Le réglage coupé puis remis : la suppression reste.
  await setGiven(gm.page, false);
  await expect.poll(() => given(gm.page, HERO)).toEqual([]);
  await setGiven(gm.page, true);
  await expect.poll(() => given(gm.page, HERO)).toEqual([FLIGHT]);
  await all();
  expect(await given(gm.page, HERO)).toEqual([FLIGHT]);

  await remove(player.page, HERO, 'grv');
  await expect.poll(() => given(gm.page, HERO)).toEqual([]);

  // Reprise : tout revient.
  await all();
  await create(player.page, HERO, [POWER]);
  await expect.poll(() => given(gm.page, HERO)).toEqual([FLIGHT, LASH]);
});

test('réglage coupé : une surge gagnée ne donne rien ; remis, le personnage déjà en jeu les reçoit', async ({
  gm,
  player,
}) => {
  await setGiven(gm.page, false);
  await settled(gm.page, player.page);
  await create(player.page, HERO, [POWER]);
  await settled(player.page, gm.page);
  expect(await given(gm.page, HERO)).toEqual([]);
  await setGiven(gm.page, true);
  await expect.poll(() => given(gm.page, HERO)).toEqual([FLIGHT, LASH]);
});

test('un personnage créé avec sa surge, puis copié, a chaque action une fois', async ({ gm }) => {
  const names = await gm.page.evaluate(async (power) => {
    const made = await Actor.create({ name: 'Nouveau (essai)', type: 'character', items: [power] });
    return [made.name as string];
  }, POWER);
  await expect.poll(() => given(gm.page, names[0]!)).toEqual([FLIGHT, LASH]);
  await gm.page.evaluate(
    (name) => game.actors.getName(name).clone({ name: 'Copie (essai)' }, { save: true }),
    names[0]!,
  );
  await settled(gm.page);
  expect(await given(gm.page, 'Copie (essai)')).toEqual([FLIGHT, LASH]);
  await gm.page.evaluate(async () => {
    for (const name of ['Nouveau (essai)', 'Copie (essai)'])
      await game.actors.getName(name)?.delete();
  });
});

const tagged = { tag: '@handbook' };

interface Use {
  /** Le `system.id` de l'action, ou l'empreinte de celui-ci. */
  action: string;
  points?: number;
  targets: string[];
  roll?: boolean;
}

/** Vise, utilise l'action et répond aux fenêtres du système, jusqu'à la dépense. */
async function use(page: Page, others: Page[], { action, points, targets, roll }: Use) {
  const before = await page.evaluate(() => game.messages.size as number);
  await page.evaluate(
    async ({ id, hero, action, targets }) => {
      const { catalog } = game.modules.get(id).api;
      const placeables = canvas.tokens.placeables as any[];
      canvas.tokens.setTargets?.([]);
      for (const token of placeables) token.setTarget(false, { releaseOthers: false });
      for (const name of targets)
        placeables.find((each) => each.name === name).setTarget(true, { releaseOthers: false });
      const actor = game.actors.getName(hero);
      const nested = (items: any[]): any[] =>
        items.flatMap((item) => [item, ...nested([...(item.items ?? [])])]);
      const item = nested([...actor.items]).find(
        ({ type, system }) =>
          type === 'action' &&
          !!system.id &&
          (system.id === action || catalog.fingerprint(system.id) === action),
      );
      if (!item) throw new Error('action absente du personnage');
      void actor.useItem(item);
    },
    { id: MODULE_ID, hero: HERO, action, targets },
  );
  const consume = page.locator('.item-consume');
  const dialog = page.locator('.roll-configuration, dialog.application:not(.item-consume)');
  if (points !== undefined) {
    await consume.locator('input[type="number"]').last().fill(String(points));
    await consume.locator('input[type="number"]').last().blur();
    await consume.locator('[data-action="continue"]').click();
    await expect(consume).toHaveCount(0);
  }
  if (roll) {
    await dialog
      .last()
      .locator('button[type="submit"], button[data-action="submit"], button.default')
      .first()
      .click();
    await expect(dialog).toHaveCount(0);
  }
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  await settled(page, ...others);
}

/** Ce que porte un personnage, vu de cette page. */
const carried = (page: Page, name: string) =>
  page.evaluate(
    ([id, name]) =>
      game.modules
        .get(id)
        .api.infusions.on(game.actors.getName(name))
        .map(({ surge, points, upkeep, effect }: any) => ({
          surge,
          points,
          upkeep,
          statuses: [...fromUuidSync(effect).statuses] as string[],
        })),
    [MODULE_ID, name] as const,
  );

const flying = (page: Page, name: string) =>
  page.evaluate((name) => {
    const { rate } = game.actors.getName(name).system.movement.fly;
    return (rate?.value ?? 0) as number;
  }, name);

const has = (page: Page, name: string, status: string) =>
  page.evaluate(([name, status]) => game.actors.getName(name).statuses.has(status) as boolean, [
    name,
    status,
  ] as const);

/** Règle, chez le MJ, la pose annoncée au joueur : acceptée ou refusée. */
async function settlePending(gm: Page, player: Page, accept: boolean) {
  const asked = await player.evaluate(() => {
    const g = globalThis as any;
    const request = g.__asked;
    delete g.__asked;
    if (!request) throw new Error('rien n’attend');
    return request;
  });
  await gm.evaluate(
    async ([id, asked, accept]) => {
      const { infusions, rules } = game.modules.get(id).api;
      await (accept ? rules.run(asked) : infusions.refuse(asked));
    },
    [MODULE_ID, asked, accept] as const,
  );
}

const listen = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    g.__askedHook = Hooks.on(`${id}.rule`, (event: any) => {
      if (event.rule === 'infusion.place' && event.phase === 'due') g.__asked = event.request;
    });
  }, MODULE_ID);

test.afterEach(async ({ player }) => {
  await player.page.evaluate((id) => {
    const g = globalThis as any;
    if (g.__askedHook) Hooks.off(`${id}.rule`, g.__askedHook);
    delete g.__asked;
    delete g.__askedHook;
  }, MODULE_ID);
});

const endAll = (gm: Page) =>
  gm.evaluate(
    async ([id, hero]) => {
      const { infusions } = game.modules.get(id).api;
      const [first] = infusions.by(game.actors.getName(hero)).filter(({ parent }: any) => !parent);
      await infusions.end(first.id);
    },
    [MODULE_ID, HERO] as const,
  );

async function prepare(
  gm: Page,
  player: Page,
  items: readonly BookItem[],
  ranks: Record<string, number>,
  investiture = 5,
) {
  await automate(gm, 'auto');
  await give(gm, HERO, items, ranks);
  await invest(gm, investiture);
  await listen(player);
  await settled(gm, player);
}

for (const [title, talents, speed] of [
  ['25 pieds', [], 25],
  ['40 avec le talent', ['flyingAce'], 40],
] as const) {
  test(
    `voler, un allié : ${title}, jusqu’à la fin de l’infusion`,
    tagged,
    async ({ gm, player }) => {
      await prepare(gm.page, player.page, ['grv', ...talents], { grv: 2 });
      expect(await flying(player.page, ALLY)).toBe(0);
      await use(player.page, [gm.page], { action: FLIGHT, points: 2, targets: [ALLY] });
      await expect.poll(() => flying(gm.page, ALLY)).toBe(speed);
      await settled(gm.page, player.page);
      expect(await flying(player.page, ALLY)).toBe(speed);
      expect(await flying(gm.page, HERO)).toBe(0);
      expect(await invested(gm.page)).toBe(3);
      await endAll(gm.page);
      await expect.poll(() => flying(gm.page, ALLY)).toBe(0);
    },
  );
}

test(
  'vol de groupe : l’origine finit, tout finit ; sans le talent, une seule cible',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['grv'], { grv: 2 });
    const targets = [ALLY, HERO];
    await use(player.page, [gm.page], { action: FLIGHT, points: 1, targets });
    await expect.poll(() => flying(gm.page, ALLY)).toBe(25);
    expect(await flying(gm.page, HERO)).toBe(0);
    await endAll(gm.page);
    await expect.poll(() => flying(gm.page, ALLY)).toBe(0);

    await give(gm.page, HERO, ['groupFlight']);
    await settled(gm.page, player.page);
    await use(player.page, [gm.page], { action: FLIGHT, points: 1, targets });
    await expect.poll(() => flying(gm.page, ALLY)).toBe(25);
    await expect.poll(() => flying(gm.page, HERO)).toBe(25);
    expect(await invested(gm.page)).toBe(3);
    await endAll(gm.page);
    await expect.poll(() => flying(gm.page, ALLY)).toBe(0);
    await expect.poll(() => flying(gm.page, HERO)).toBe(0);
  },
);

test(
  'projeter un adversaire : raté, tout est rendu ; réussi, entravé jusqu’au prochain tour de l’auteur',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['grv'], { grv: 2 });
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await combat.activate(player.page, HERO);
    const lash = { action: LASH, points: 1, targets: [FOE], roll: true };
    await use(player.page, [gm.page], lash);
    await expect.poll(() => invested(gm.page)).toBe(4);
    expect(await carried(gm.page, FOE)).toEqual([]);
    await settlePending(gm.page, player.page, false);
    await expect.poll(() => invested(gm.page)).toBe(5);
    expect(await has(gm.page, FOE, 'restrained')).toBe(false);

    await use(player.page, [gm.page], lash);
    await settlePending(gm.page, player.page, true);
    await expect.poll(() => has(gm.page, FOE, 'restrained')).toBe(true);
    expect(await invested(gm.page)).toBe(4);
    const skill = await gm.page.evaluate(
      ([name, id]) =>
        game.actors.getName(name).items.find((item: any) => item.system.id === id).system.skillTest
          .skill as string,
      [HERO, LASH] as const,
    );
    expect(skill).toBe('grv');

    await combat.activate(gm.page, FOE);
    expect(await has(gm.page, FOE, 'restrained')).toBe(true);
    await combat.nextRound();
    expect(await has(gm.page, FOE, 'restrained')).toBe(true);
    await combat.activate(player.page, HERO);
    if (await windowOf(player.page).count()) await answer(player.page, combat);
    await expect.poll(() => has(gm.page, FOE, 'restrained')).toBe(false);
  },
);

test(
  'coller : immobilisé, ou entravé avec le talent ; la cadence longue suit les rangs',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['adh'], { adh: 3 });
    const stick = { action: FULL, points: 1, targets: [FOE], roll: true };
    await use(player.page, [gm.page], stick);
    await settlePending(gm.page, player.page, true);
    await expect
      .poll(() => carried(gm.page, FOE))
      .toEqual([{ surge: 'adh', points: 1, upkeep: {}, statuses: ['immobilized'] }]);
    await endAll(gm.page);
    await give(gm.page, HERO, ['livingAdhesion', 'extendedAdhesion']);
    await settled(gm.page, player.page);
    await use(player.page, [gm.page], { ...stick, points: 2 });
    await settlePending(gm.page, player.page, true);
    const long = { surge: 'adh', upkeep: { every: { ranks: 'adh' } }, statuses: ['restrained'] };
    await expect.poll(() => carried(gm.page, FOE)).toEqual([{ ...long, points: 2 }]);
  },
);

test(
  'vêtements rigides : ralenti, désavantage aux tests physiques',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['tsn'], { tsn: 1 });
    await use(player.page, [gm.page], { action: RIGID, points: 1, targets: [FOE], roll: true });
    await settlePending(gm.page, player.page, true);
    await expect.poll(() => has(gm.page, FOE, 'slowed')).toBe(true);
    const kinds = await gm.page.evaluate(
      ([id, foe]) => {
        const { rolls } = game.modules.get(id).api;
        const actor = game.actors.getName(foe);
        return ['ath', 'dec'].map((skill) => rolls.resolve({ actor, skill }).d20 as string);
      },
      [MODULE_ID, FOE] as const,
    );
    expect(kinds).toEqual(['disadvantage', 'none']);
  },
);

test(
  'déguiser quelqu’un : 1 point par round ; dans sa gemme avec le talent, selon les rangs',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['ill', 'lingering'], { ill: 2 });
    await use(player.page, [gm.page], { action: DISGUISE, points: 1, targets: [ALLY] });
    await expect
      .poll(() => carried(gm.page, ALLY))
      .toEqual([{ surge: 'ill', points: 1, upkeep: {}, statuses: [] }]);
    const upkeep = await gm.page.evaluate(
      async ([id, hero, ally, action]) => {
        const author = game.actors.getName(hero);
        const [gem] = await game.actors
          .getName(ally)
          .createEmbeddedDocuments('Item', [{ name: 'Gemme (essai)', type: 'loot' }]);
        const origin = author.items.find((item: any) => item.system.id === action).uuid;
        const options = { surge: 'ill', points: 2, into: gem.uuid, origin };
        return (await game.modules.get(id).api.infusions.infuse(author, options)).change.after
          .upkeep;
      },
      [MODULE_ID, HERO, ALLY, DISGUISE] as const,
    );
    expect(upkeep).toEqual({ every: { ranks: 'ill' } });
  },
);

test(
  'se déguiser avec l’action du livre : gratuit tant qu’il reste 1 d’investiture',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['ill'], { ill: 1 }, 2);
    await use(player.page, [gm.page], { action: BOOK.disguise, targets: [] });
    await expect
      .poll(() => carried(gm.page, HERO))
      .toEqual([{ surge: 'ill', points: null, upkeep: { free: 'always' }, statuses: [] }]);
    expect(await invested(gm.page)).toBe(2);
  },
);

test(
  'faire repousser avec l’action du livre : soigné à son tour, une fois',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['prg'], { prg: 1 });
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.resources.hea.max': { override: 60, useOverride: true } });
      await actor.update({ 'system.resources.hea.value': 5 });
    }, ALLY);
    const health = () =>
      gm.page.evaluate((name) => game.actors.getName(name).system.resources.hea.value, ALLY);
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await combat.activate(player.page, HERO);
    await use(player.page, [gm.page], { action: BOOK.regrowth, points: 1, targets: [ALLY] });
    await expect.poll(async () => (await carried(gm.page, ALLY)).length).toBe(1);
    expect(await health()).toBe(5);
    await combat.activate(player.page, ALLY);
    await expect.poll(health).toBeGreaterThan(5);
  },
);

const defense = (page: Page, name: string) =>
  page.evaluate((name) => game.actors.getName(name).system.defenses.phy.value as number, name);

/** Le `system.id` de l'action du livre que porte le héros, par son empreinte. */
const bookAction = (page: Page, item: BookItem) =>
  page.evaluate(
    ([id, hero, print]) => {
      const nested = (list: any[]): any[] =>
        list.flatMap((each) => [each, ...nested([...(each.items ?? [])])]);
      const { catalog } = game.modules.get(id).api;
      return nested([...game.actors.getName(hero).items]).find(
        (each) =>
          each.type === 'action' &&
          !!each.system.id &&
          catalog.fingerprint(each.system.id) === print,
      ).system.id as string;
    },
    [MODULE_ID, HERO, BOOK[item as keyof typeof BOOK]] as const,
  );

const traces = (page: Page) =>
  page.evaluate(([id, hero]) => (game.actors.getName(hero).flags[id]?.pending ?? {}) as object, [
    MODULE_ID,
    HERO,
  ] as const);

/** Les notifications du socle, et elles seules. */
const spyNotifications = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    g.__notified = [];
    g.__notify = { info: ui.notifications.info, warn: ui.notifications.warn };
    const ours = Object.values(flatten(game.i18n.translations.CES ?? {})) as string[];
    function flatten(tree: any, prefix = ''): Record<string, string> {
      return Object.fromEntries(
        Object.entries(tree).flatMap(([key, value]) =>
          typeof value === 'string'
            ? [[prefix + key, value]]
            : Object.entries(flatten(value, `${prefix}${key}.`)),
        ),
      );
    }
    const starts = ours.map((text) => text.split('{')[0]!).filter((text) => text.length > 8);
    for (const level of ['info', 'warn'] as const)
      ui.notifications[level] = function (message: string, options: object) {
        if (starts.some((start) => String(message).startsWith(start))) g.__notified.push(message);
        return g.__notify[level].call(this, message, options);
      };
  });
const notified = (page: Page) => page.evaluate(() => (globalThis as any).__notified as string[]);
const restoreNotifications = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    Object.assign(ui.notifications, g.__notify);
    delete g.__notify;
    delete g.__notified;
  });

for (const [title, items, bonus] of [
  ['+2', ['tsn', 'hardenedDefense'], 2],
  ['+4 avec le talent', ['tsn', 'clothsmith'], 4],
] as const) {
  test(
    `durcir la défense avec l’action du livre : ${title}, une seule fois`,
    tagged,
    async ({ gm, player }) => {
      await prepare(gm.page, player.page, items, { tsn: 1 });
      const before = [await defense(gm.page, ALLY), await defense(gm.page, HERO)];
      const origin = await gm.page.evaluate(
        ([id, hero, general]) => {
          const nested = (list: any[]): any[] =>
            list.flatMap((item) => [item, ...nested([...(item.items ?? [])])]);
          const { catalog } = game.modules.get(id).api;
          return nested([...game.actors.getName(hero).items]).find(
            (item) =>
              item.type === 'action' &&
              catalog.find(item)?.infuses?.surge === 'tsn' &&
              !item.system.id.startsWith('ces-') &&
              // L'action générale de Tension infuse aussi (#120).
              catalog.fingerprint(item.system.id) !== general,
          ).system.id as string;
        },
        [MODULE_ID, HERO, BOOK.tension] as const,
      );
      const harden = { action: origin, points: 1, targets: [ALLY] };
      await use(player.page, [gm.page], harden);
      await expect.poll(() => defense(gm.page, ALLY)).toBe(before[0]! + bonus);
      await expect.poll(() => invested(gm.page)).toBe(4);
      await use(player.page, [gm.page], harden);
      await expect.poll(async () => (await carried(gm.page, ALLY)).length).toBe(2);
      expect(await defense(player.page, ALLY)).toBe(before[0]! + bonus);
      expect(await defense(gm.page, HERO)).toBe(before[1]);
    },
  );
}

test(
  'un adversaire qui n’a que l’action du livre reçoit celles de la surge',
  tagged,
  async ({ gm }) => {
    await gm.page.evaluate(
      async ([id, foe]) => {
        const { catalog } = game.modules.get(id).api;
        const print = 'a6b661a266d63d6a28f2cc250b6b343ee485f6850adc93229829749ac2b67b4e';
        for (const pack of game.packs.filter(({ metadata }: any) => metadata.type === 'Item')) {
          const powers = await pack.getDocuments({ type: 'power' });
          const inside = powers.flatMap((power: any) => [...(power.items ?? [])]);
          const action = inside.find(
            ({ type, system }: any) =>
              type === 'action' && system.id && catalog.fingerprint(system.id) === print,
          );
          if (!action) continue;
          await game.actors.getName(foe).createEmbeddedDocuments('Item', [action.toObject()]);
          return;
        }
        throw new Error('action absente du Handbook');
      },
      [MODULE_ID, FOE] as const,
    );
    await expect.poll(() => given(gm.page, FOE)).toEqual([FLIGHT, LASH]);
    await setGiven(gm.page, false);
    await expect.poll(() => given(gm.page, FOE)).toEqual([]);
  },
);

test(
  'réglage coupé : les actions du livre ne sont plus reliées ; ce qui est posé ou écrit reste',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['tsn', 'hardenedDefense', 'prg', 'ill'], {
      tsn: 1,
      prg: 1,
      ill: 1,
    });
    const harden = await bookAction(gm.page, 'hardenedDefense');
    const before = await defense(gm.page, ALLY);
    await use(player.page, [gm.page], { action: harden, points: 1, targets: [ALLY] });
    await expect.poll(() => defense(gm.page, ALLY)).toBe(before + 2);

    await setGiven(gm.page, false);
    await automate(gm.page, 'manual');
    await settled(gm.page, player.page);
    // L'infusion posée avant continue, et finit comme les autres.
    expect(await defense(player.page, ALLY)).toBe(before + 2);
    await endAll(gm.page);
    await expect.poll(() => defense(gm.page, ALLY)).toBe(before);

    await spyNotifications(player.page);
    try {
      const rest = await invested(gm.page);
      // Aucune fenêtre de dépense pour les deux premières : `use` n'attend que le message de l'action.
      await use(player.page, [gm.page], { action: harden, targets: [ALLY] });
      await use(player.page, [gm.page], { action: BOOK.disguise, targets: [] });
      expect(await invested(gm.page)).toBe(rest);
      // Le soin du livre demande lui-même son investiture : le système la prend, rien ne revient.
      await use(player.page, [gm.page], { action: BOOK.regrowth, points: 2, targets: [ALLY] });
      await expect.poll(() => invested(gm.page)).toBe(rest - 2);
      expect(await carried(gm.page, ALLY)).toEqual([]);
      expect(await carried(gm.page, HERO)).toEqual([]);
      expect(await traces(gm.page)).toEqual({});
      expect(await notified(player.page)).toEqual([]);
    } finally {
      await restoreNotifications(player.page);
    }

    // Écrite à la main sur l'objet, l'infusion reste. Sur le soin, qui demande lui-même son investiture.
    const regrowth = await bookAction(gm.page, 'regrowth');
    await gm.page.evaluate(
      ([id, hero, action]) => {
        const nested = (list: any[]): any[] =>
          list.flatMap((item) => [item, ...nested([...(item.items ?? [])])]);
        const item = nested([...game.actors.getName(hero).items]).find(
          (each) => each.type === 'action' && each.system.id === action,
        );
        return item
          .setFlag(id, 'action', { infuses: { surge: 'prg', into: ['character'] } })
          .then(() => undefined);
      },
      [MODULE_ID, HERO, regrowth] as const,
    );
    await settled(gm.page, player.page);
    await automate(gm.page, 'auto');
    await use(player.page, [gm.page], { action: regrowth, points: 1, targets: [ALLY] });
    await expect.poll(async () => (await carried(gm.page, ALLY)).length).toBe(1);
  },
);

/** Pose directement une infusion, avec la cadence de ses talents, et la rend. */
const infuse = (page: Page, author: string, surge: string, points: number, into: string) =>
  page.evaluate(
    async ([id, author, surge, points, into]) => {
      const target = into.includes('.') ? into : game.actors.getName(into);
      const actor = game.actors.getName(author);
      const { infusions } = game.modules.get(id).api;
      const result = await infusions.infuse(actor, { surge, points, into: target });
      if (!result.ok) throw new Error(result.refused);
      return result.change.after;
    },
    [MODULE_ID, author, surge, points, into] as const,
  );

const left = (page: Page) =>
  page.evaluate(
    ([id, hero, foe]) =>
      [hero, foe].flatMap((name) =>
        game.modules
          .get(id)
          .api.infusions.by(game.actors.getName(name))
          .map(({ points }: any) => points as number),
      ),
    [MODULE_ID, HERO, FOE] as const,
  );

type Combat = Awaited<ReturnType<typeof seat>>;

/** Le tour suivant du personnage, sans rien remettre. */
async function nextTurn(player: Page, combat: Combat) {
  await combat.nextRound();
  await combat.activate(player, HERO);
  if (await windowOf(player).count()) await answer(player, combat);
}

test('cadence longue, 3 rangs et 2 points : six rounds', tagged, async ({ gm, player }) => {
  await prepare(gm.page, player.page, ['adh', 'extendedAdhesion'], { adh: 3 });
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, HERO, 'adh', 2, FOE);
  const seen: number[][] = [];
  for (let round = 1; round <= 6; round += 1) {
    await nextTurn(player.page, combat);
    seen.push(await left(gm.page));
  }
  expect(seen).toEqual([[2], [2], [1], [1], [1], []]);
});

test(
  'un objet tenu, avec le talent : rien ne se dépense tant que l’auteur a 1 d’investiture',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['tsn', 'extendedTension'], { tsn: 1 }, 1);
    const held = await gm.page.evaluate(async (name) => {
      const items = [{ name: 'Bâton (essai)', type: 'weapon', system: { equipped: true } }];
      return (await game.actors.getName(name).createEmbeddedDocuments('Item', items))[0]
        .uuid as string;
    }, HERO);
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await combat.activate(player.page, HERO);
    await infuse(gm.page, HERO, 'tsn', 2, held);
    await nextTurn(player.page, combat);
    await nextTurn(player.page, combat);
    expect(await left(gm.page)).toEqual([2]);
    await invest(gm.page, 0);
    await nextTurn(player.page, combat);
    await expect.poll(() => left(gm.page)).toEqual([1]);
  },
);

test(
  'vol de groupe en combat : averti sans le second talent, sans blocage',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['grv', 'groupFlight'], { grv: 2 });
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await combat.activate(player.page, HERO);
    const warnings = (page: Page) =>
      page.evaluate(() => {
        const g = globalThis as any;
        const seen = g.__warned ?? [];
        delete g.__warned;
        return seen as string[];
      });
    const spy = (page: Page) =>
      page.evaluate(() => {
        const g = globalThis as any;
        g.__warned = [];
        g.__warn ??= ui.notifications.warn;
        ui.notifications.warn = function (message: string, options: object) {
          g.__warned.push(message);
          return g.__warn.call(this, message, options);
        };
      });
    const restore = (page: Page) =>
      page.evaluate(() => {
        const g = globalThis as any;
        ui.notifications.warn = g.__warn;
        delete g.__warn;
      });
    const fly = { action: FLIGHT, points: 1, targets: [ALLY, HERO] };
    await spy(player.page);
    try {
      await use(player.page, [gm.page], fly);
      await expect.poll(() => flying(gm.page, HERO)).toBe(25);
      expect(await warnings(player.page)).toHaveLength(1);
      await endAll(gm.page);
      await expect.poll(() => flying(gm.page, HERO)).toBe(0);
      await give(gm.page, HERO, ['aerialSquadron']);
      await settled(gm.page, player.page);
      await spy(player.page);
      await use(player.page, [gm.page], fly);
      await expect.poll(() => flying(gm.page, HERO)).toBe(25);
      expect(await warnings(player.page)).toEqual([]);
    } finally {
      await restore(player.page);
    }
  },
);

test('l’auteur supprimé du monde : ses infusions durent jusqu’à épuisement', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  const name = 'Auteur de passage (essai)';
  const id = await gm.page.evaluate(
    async (name) => (await Actor.create({ name, type: 'character' })).id as string,
    name,
  );
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(player.page, HERO);
  await infuse(gm.page, name, 'grv', 2, FOE);
  await gm.page.evaluate(
    (id) =>
      game.actors
        .get(id)
        .delete()
        .then(() => undefined),
    id,
  );
  await combat.wait();
  const on = async () => (await carried(gm.page, FOE)).map(({ points }: any) => points);
  expect(await on()).toEqual([2]);
  const seen: unknown[] = [];
  for (let round = 0; round < 3; round += 1) {
    await combat.nextRound();
    await combat.activate(player.page, HERO);
    seen.push(await on());
  }
  // Posée pendant le premier round, qui ne compte pas.
  expect(seen).toEqual([[2], [1], []]);
});

test('sans joueur pour l’auteur, la fenêtre du début du tour est chez le MJ', async ({
  gm,
  player,
}) => {
  await automate(gm.page, 'auto');
  await invest(gm.page, 3);
  await gm.page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .update({ ownership: { default: 0, [game.users.getName('Joueur').id]: 0 } })
        .then(() => undefined),
    HERO,
  );
  const combat = await seat(gm.page, player.page);
  await combat.start();
  await combat.activate(gm.page, HERO);
  await infuse(gm.page, HERO, 'grv', 2, FOE);
  await combat.nextRound();
  await combat.activate(gm.page, HERO);
  expect(await windowOf(player.page).count()).toBe(0);
  await answer(gm.page, combat, { one: ['grv', 1] });
  await expect.poll(() => left(gm.page)).toEqual([2]);
  expect(await invested(gm.page)).toBe(2);
});

test(
  'les deux tours d’un boss : un seul point par round',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    await gm.page.evaluate(
      (name) =>
        game.actors
          .getName(name)
          .update({ 'system.role': 'boss' })
          .then(() => undefined),
      FOE,
    );
    const combat = await seat(gm.page, player.page);
    await combat.start();
    await infuse(gm.page, FOE, 'grv', 3, ALLY);
    const seen: number[][] = [];
    for (let round = 1; round <= 2; round += 1) {
      if (round > 1) await combat.nextRound();
      for (const row of [0, 1]) {
        await combat.activate(gm.page, FOE, row);
        seen.push(await left(gm.page));
      }
    }
    expect(seen).toEqual([[2], [2], [1], [1]]);
  },
);

test(
  'réinfuser refusé faute d’action : rien n’est remis, rien n’est payé',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    await automate(gm.page, 'auto');
    await invest(gm.page, 5);
    await gm.page.evaluate(
      (id) => game.settings.set(id, 'checkActionUsability', 'block'),
      ENCOUNTERS,
    );
    await create(gm.page, HERO, [
      {
        name: 'Tout dépenser (essai)',
        type: 'action',
        system: { activation: { type: 'utility', cost: { type: 'act', value: 3 } } },
      },
    ]);
    const combat = await seat(gm.page, player.page);
    await combat.start();
    // Un tour lent : trois actions.
    await player.page.evaluate(
      (id) => game.combat.combatants.get(id).setFlag('cosmere-rpg', 'turnSpeed', 'slow'),
      combat.ids[0]!,
    );
    await combat.wait();
    await combat.activate(player.page, HERO);
    await infuse(gm.page, HERO, 'grv', 2, FOE);
    await settled(gm.page, player.page);
    const again = async () => {
      await player.page.evaluate((hero) => game.actors.getName(hero).sheet.render(true), HERO);
      const sheet = player.page.locator('.application.sheet.actor').last();
      await sheet.locator('nav [data-tab="effects"]').first().click();
      const row = sheet.locator(`.ces-infusion[data-infusion="${await idOf(player.page, 'grv')}"]`);
      await row.getByRole('button', { name: REINFUSE }).click();
      await windowOf(player.page).locator('button[data-action="ok"]').click();
      // Elle se ferme en s'animant.
      await expect(windowOf(player.page)).toHaveCount(0);
      await settled(player.page, gm.page);
    };
    await player.page.evaluate(
      (hero) =>
        game.actors
          .getName(hero)
          .items.getName('Tout dépenser (essai)')
          .use()
          .then(() => undefined),
      HERO,
    );
    await settled(player.page, gm.page);
    await again();
    expect(await left(gm.page)).toEqual([2]);
    expect(await invested(gm.page)).toBe(5);

    // La même demande, permise : c'est bien le manque d'action qui refusait.
    await gm.page.evaluate(
      (id) => game.settings.set(id, 'checkActionUsability', 'none'),
      ENCOUNTERS,
    );
    await settled(gm.page, player.page);
    await again();
    await expect.poll(() => left(gm.page)).toEqual([3]);
    expect(await invested(gm.page)).toBe(4);
  },
);

test('les vrais talents de portée et l’action de reprise sont reconnus', tagged, async ({ gm }) => {
  await give(gm.page, HERO, ['distant', 'deepenedBond', 'reclamation']);
  const rules = await gm.page.evaluate(
    ([id, hero]) => {
      const { catalog } = game.modules.get(id).api;
      return [...game.actors.getName(hero).items].flatMap((item: any) => {
        const { infusionReach, recovers } = catalog.find(item) ?? {};
        return infusionReach || recovers ? [infusionReach ?? { recovers }] : [];
      }) as object[];
    },
    [MODULE_ID, HERO] as const,
  );
  for (const rule of [{ feet: 20 }, { bond: 100 }, { recovers: true }])
    expect(rules).toContainEqual(rule);
});

// Les actions générales des surges (issue #120), sans module de cartes : l'essai accepte la pose à sa place, avec l'objet ou le
// lieu choisi.
const GENERAL = [
  { surge: 'adh', action: BOOK.adhesion, roll: false },
  { surge: 'chs', action: BOOK.cohesion, roll: true },
  { surge: 'grv', action: BOOK.gravitation, roll: true },
  { surge: 'tsn', action: BOOK.tension, roll: true },
] as const;

/** Un objet inanimé dans l'inventaire du héros. */
const thing = (page: Page) =>
  page.evaluate(async (name) => {
    const items = [{ name: 'Caisse (essai)', type: 'loot' }];
    return (await game.actors.getName(name).createEmbeddedDocuments('Item', items))[0]
      .uuid as string;
  }, HERO);

/** La demande annoncée au joueur, acceptée par lui sur ce qu'il a choisi. */
const accept = (player: Page, into: string | { location: string }) =>
  player.evaluate(
    async ([id, into]) => {
      const g = globalThis as any;
      const request = g.__asked;
      delete g.__asked;
      if (!request) throw new Error('rien n’attend');
      request.data.into = into;
      await game.modules.get(id).api.rules.run(request);
    },
    [MODULE_ID, into] as const,
  );

const made = (page: Page) =>
  page.evaluate(
    ([id, hero]) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(hero))
        .map(({ surge, target, points, upkeep, location }: any) => ({
          surge,
          target,
          points,
          every: upkeep.every,
          free: upkeep.free,
          location,
        })),
    [MODULE_ID, HERO] as const,
  );

for (const { surge, action, roll } of GENERAL) {
  test(
    `action générale ${surge} : un personnage visé ne reçoit rien ; l’objet choisi porte les points, qui s’épuisent`,
    tagged,
    async ({ gm, player }) => {
      await prepare(gm.page, player.page, [surge], { [surge]: 2 });
      const combat = await seat(gm.page, player.page);
      await combat.start();
      await combat.activate(player.page, HERO);
      const item = await thing(gm.page);
      await settled(gm.page, player.page);
      await use(player.page, [gm.page], { action, points: 2, targets: [ALLY], roll });
      // La demande attend : sans module de cartes, rien ne se passe de plus.
      await expect.poll(async () => Object.values(await traces(gm.page)).length).toBe(1);
      expect(await carried(gm.page, ALLY)).toEqual([]);
      expect(await carried(gm.page, HERO)).toEqual([]);
      expect(await invested(gm.page)).toBe(3);

      await accept(player.page, item);
      await expect
        .poll(() => made(gm.page))
        .toEqual([{ surge, target: 'item', points: 2, every: undefined, free: undefined }]);
      expect(await traces(gm.page)).toEqual({});
      expect(await carried(gm.page, ALLY)).toEqual([]);

      await nextTurn(player.page, combat);
      await expect.poll(() => left(gm.page)).toEqual([1]);
      await nextTurn(player.page, combat);
      await expect.poll(() => left(gm.page)).toEqual([]);
    },
  );
}

for (const [surge, talent, action, roll, paced] of [
  ['adh', 'extendedAdhesion', BOOK.adhesion, false, { every: { ranks: 'adh' }, free: undefined }],
  ['tsn', 'extendedTension', BOOK.tension, true, { every: { ranks: 'tsn' }, free: 'held' }],
] as const) {
  test(`action générale ${surge} : la cadence du talent`, tagged, async ({ gm, player }) => {
    await prepare(gm.page, player.page, [surge, talent], { [surge]: 2 });
    const item = await thing(gm.page);
    await settled(gm.page, player.page);
    await use(player.page, [gm.page], { action, points: 1, targets: [], roll });
    await accept(player.page, item);
    await expect
      .poll(() => made(gm.page))
      .toEqual([{ surge, target: 'item', points: 1, ...paced }]);
  });
}

test(
  'action générale sur un lieu : sans cible, sans message ; la demande attend, puis le lieu la porte',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['chs'], { chs: 1 });
    await spyNotifications(player.page);
    try {
      await use(player.page, [gm.page], {
        action: BOOK.cohesion,
        points: 1,
        targets: [],
        roll: true,
      });
      await expect.poll(async () => Object.values(await traces(gm.page)).length).toBe(1);
      expect(await made(gm.page)).toEqual([]);
      expect(await notified(player.page)).toEqual([]);
    } finally {
      await restoreNotifications(player.page);
    }
    await accept(player.page, { location: 'le muret (essai)' });
    await expect
      .poll(() => made(gm.page))
      .toMatchObject([{ surge: 'chs', target: 'location', points: 1 }]);
  },
);

test(
  'action générale, réglage des surges coupé : rien n’est demandé',
  tagged,
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, ['adh'], { adh: 1 });
    await setGiven(gm.page, false);
    await settled(gm.page, player.page);
    await use(player.page, [gm.page], { action: BOOK.adhesion, points: 1, targets: [] });
    expect(await traces(gm.page)).toEqual({});
    expect(await made(gm.page)).toEqual([]);
  },
);
