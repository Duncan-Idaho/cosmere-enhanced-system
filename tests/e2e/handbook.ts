// Prend un objet du Stormlight Handbook pour un essai, par l'empreinte de son identifiant ; rien de son contenu n'est recopié.
import type { Page } from '@playwright/test';
import { HERO } from './combat';
import { expect } from './fixtures';
import { settled } from './foundry';
import { HANDBOOK } from './modules';
import { MODULE_ID } from './world';

/** Un pouvoir se désigne par son identifiant, celui de sa surge ; le reste, par son empreinte. */
export const BOOK = {
  flyingAce: '919403e547f950f07edf871bc0b07ec65c5538589a2336dfa4d50584dd0ccdf8',
  multipleLashings: '0e7eeaefd8139256eddb1015ace1c585617162b68f9197825fa25962f5408047',
  groupFlight: '3670c4d650fc74acbc04753cc29bb8d683754efcd8f45cb2a12a6d9e616951d0',
  aerialSquadron: '997c633ce71ec722a0cc63611a6e0b6e7b81a0a69d27a3d84d1552a4ba9b65c7',
  livingAdhesion: 'f8bd54daf57dc55b24a21106f2dd9133297867754a1e7fa9c25e960f5e30cf0b',
  extendedAdhesion: '248335efd75cc34b3cc97a8de3034030b69e8708d4f3e918eb65e8c3ff19d2bb',
  extendedTension: '798e3a13c2463ceef39b4461f39b4c90f2f17f740f9c7cc772a695a6e1fb7a39',
  hardenedDefense: 'adc2fb8c022d7caaebf58eaccd6c61f6a2b5cd7df3d46224e723d5b75b200fc7',
  clothsmith: 'bb11f53552b5eab6ebabf289b043256518f1f6fb65350de9d050b9cb64a26c97',
  adhesion: '0087c8b2ff240c7c861aa60f83eb81daad086190b9fceecd2272eb061e1592b5',
  cohesion: '4e1f11675e8da9741aee312a9d9d766c419563378d170147a33afaad3ce715a2',
  gravitation: 'a6b661a266d63d6a28f2cc250b6b343ee485f6850adc93229829749ac2b67b4e',
  tension: '3d34025b93d0dca03f260368811ca89606892242238c648a84077e7844b5a537',
  regrowth: '4eed6976b77d23163e16360fe2705d6e3d389574d9af9bddc1e982df4a2485df',
  disguise: '9a991095a5b08768a7040ffa00827cdc87001afe507dfcf7e8ffcb8ffd091d59',
  lingering: 'c313420c7524080be59831a076b333ce20f4188b5cc786715bca47c252f5df7e',
  distant: 'ce845803ab16a7e6dd68f07dd35fc493af5c699c53df75f10b87c18dbf7f5199',
  deepenedBond: '9b223e612efa7b685a0abe4b3a4a1c8bccb6fad0e85e27d364428b5ed32b251f',
  reclamation: '656c9f7e25b46835ee218398892b7e00a9a3b0600d5672791a17002d6ed084fc',
  abrasion: '5bc08c9fad93d0732692779e1d219e50d522295faa56bafc775bd6e4c477c650',
  progression: '608c132bcbf4e70897f53e7e656f570065899d24f90717e6b0eee243e4d2aa78',
  illumination: '00731e6ff58328db572e606c07206e6f8c66464d415e15df3bdb38b62af13e0d',
  physicalIllusion: '6dee7e291120fd536dfa20851c92c6a10ce1bdb24960f20645120b4c6c0c7217',
  fineControl: '70b47cfafb0f7676fbaabbedde9b1fe5030c17ec117760dc6823d055b0acbd64',
  multiplicative: 'd3dbd6c22c3d2a9a92340135664351061d3ba9ea6f16e705d231669ffb61f0c6',
  endlessIllusions: '0d2661c78ab21737a064f234af0614874fa026c112d9a20aa36fcee5e3fccd90',
} as const;

export type BookItem = keyof typeof BOOK | 'grv' | 'adh' | 'tsn' | 'chs' | 'prg' | 'ill' | 'abr';

/** Donne ces objets du livre au personnage, avec ces rangs dans les surges nommées. */
export const give = (
  page: Page,
  actor: string,
  wanted: readonly BookItem[],
  ranks: Record<string, number> = {},
) =>
  page.evaluate(
    async ({ id, handbook, prints, name, ranks }) => {
      const { catalog } = game.modules.get(id).api;
      const owner = game.actors.getName(name);
      const packs = game.packs.filter(
        ({ metadata }: any) => metadata.packageName === handbook && metadata.type === 'Item',
      );
      for (const wanted of prints) {
        let found: any = null;
        for (const pack of packs) {
          const index = await pack.getIndex({ fields: ['system.id'] });
          const entry = index.find(({ type, system }: any) =>
            wanted.length === 3
              ? type === 'power' && system?.id === wanted
              : !!system?.id &&
                ['talent', 'action'].includes(type) &&
                catalog.fingerprint(system.id) === wanted,
          );
          if (entry) found = await pack.getDocument(entry._id);
          if (found) break;
        }
        if (!found) throw new Error(`absent du Handbook : ${wanted}`);
        await owner.createEmbeddedDocuments('Item', [found.toObject()]);
      }
      const update = Object.entries(ranks).map(([surge, rank]) => [
        `system.skills.${surge}.rank`,
        rank,
      ]);
      if (update.length) await owner.update(Object.fromEntries(update));
    },
    {
      id: MODULE_ID,
      handbook: HANDBOOK,
      prints: wanted.map((each) => (each in BOOK ? BOOK[each as keyof typeof BOOK] : each)),
      name: actor,
      ranks,
    },
  );

export interface Use {
  /** Le `system.id` de l'action, ou l'empreinte de celui-ci. */
  action: string;
  points?: number;
  targets: string[];
  roll?: boolean;
}

/** Vise, utilise l'action et répond aux fenêtres du système, jusqu'à la dépense. */
export async function use(page: Page, others: Page[], { action, points, targets, roll }: Use) {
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
    await expect(consume.locator('[data-action="continue"]')).toHaveCount(1);
    // Un coût fixe n'a qu'une case à cocher.
    const amount = consume.locator('input[type="number"]');
    if (await amount.count()) {
      await amount.last().fill(String(points));
      await amount.last().blur();
    }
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

export const traces = (page: Page) =>
  page.evaluate(([id, hero]) => (game.actors.getName(hero).flags[id]?.pending ?? {}) as object, [
    MODULE_ID,
    HERO,
  ] as const);

/** Les notifications du socle, et elles seules. */
export const spyNotifications = (page: Page) =>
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
export const notified = (page: Page) =>
  page.evaluate(() => (globalThis as any).__notified as string[]);
export const restoreNotifications = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    Object.assign(ui.notifications, g.__notify);
    delete g.__notify;
    delete g.__notified;
  });
