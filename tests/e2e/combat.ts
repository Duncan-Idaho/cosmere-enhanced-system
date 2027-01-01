// Une rencontre d'essai, menée à la souris dans le suivi de combat, et le relevé des annonces du socle.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';
import { settled } from './foundry';
import { MODULE_ID, WORLD } from './world';

export const HERO = WORLD.character;
export const FOE = WORLD.adversary;
export const ALLY = WORLD.ally;

/** Crée la rencontre avec les trois jetons et ouvre le suivi dans chaque page. */
export async function seat(gm: Page, player: Page) {
  const ids = await gm.evaluate(async (names) => {
    const scene = game.scenes.active;
    const combat = await Combat.create({ scene: scene.id, active: true });
    const tokens = [names.character, names.adversary, names.ally].map((name) =>
      scene.tokens.getName(name),
    );
    const combatants = await combat.createEmbeddedDocuments(
      'Combatant',
      tokens.map((token: any) => ({
        tokenId: token.id,
        sceneId: scene.id,
        actorId: token.actorId,
      })),
    );
    // Foundry 14 ne les rend pas toujours dans l'ordre demandé.
    return tokens.map(
      (token: any) =>
        combatants.find((combatant: any) => combatant.tokenId === token.id).id as string,
    );
  }, WORLD);
  for (const page of [gm, player]) {
    await page.locator('#sidebar [data-tab="combat"]').first().click();
    await expect(page.locator('#combat li.combatant').first()).toBeVisible();
  }
  const rows = (page: Page, name: string) =>
    page.locator('#combat li.combatant').filter({ hasText: name });
  /** Tout ce que le geste a mis en file chez le MJ est réglé, et les pages sont au repos. */
  const wait = async () => {
    await settled(gm, player);
    await gm.evaluate((id) => game.modules.get(id).api.turns.settled(), MODULE_ID);
    await settled(gm, player);
  };
  return {
    ids,
    wait,
    /** Prend le tour d'un combattant ; `row` : la ligne, pour un boss qui en a deux. */
    async activate(page: Page, name: string, row = 0) {
      await rows(page, name).nth(row).locator('[data-action="activateCombatant"]').click();
      // Survolé, le bouton s'anime sans fin et ne se laisse plus cliquer au round suivant.
      await page.mouse.move(0, 0);
      await wait();
    },
    async start() {
      await gm.locator('#combat [data-action="startCombat"]').click();
      await expect.poll(() => gm.evaluate(() => game.combat.round)).toBe(1);
      await wait();
    },
    async nextRound() {
      const round = await gm.evaluate(() => game.combat.round as number);
      await gm.locator('#combat button[data-action="nextRound"]').click();
      await expect.poll(() => gm.evaluate(() => game.combat.round)).toBe(round + 1);
      await wait();
    },
    /** Advanced Encounters : finit le tour en cours. */
    async endTurn(page: Page) {
      await page.locator('#combat [data-action="nextTurn"]').click();
      await expect.poll(() => gm.evaluate(() => game.combat.turn)).toBeNull();
      await wait();
    },
    async end() {
      await gm.evaluate(() => game.combat.delete());
      await expect.poll(() => gm.evaluate(() => game.combats.size)).toBe(0);
      await wait();
    },
  };
}

/**
 * Relève dans une page les annonces du socle, dans l'ordre : étapes de tour, règles, changements d'état. À arrêter par
 * `stopRecording` : les pages servent aux essais suivants.
 */
export const record = (page: Page) =>
  page.evaluate((id) => {
    const g = globalThis as any;
    // Un relevé laissé ouvert par un essai précédent écrirait aussi dans celui-ci.
    for (const [hook, id] of g.__ces?.hooks ?? []) Hooks.off(hook, id);
    g.__ces = { log: [] as string[], hooks: [] as [string, number][] };
    const name = (uuid: string | null) => (uuid ? fromUuidSync(uuid)?.name : null);
    const on = (hook: string, line: (event: any) => string) =>
      g.__ces.hooks.push([hook, Hooks.on(hook, (event: any) => g.__ces.log.push(line(event)))]);
    on(`${id}.turn`, (e) =>
      ['turn', e.step, e.round, name(e.actor), e.speed && e.boss ? e.speed : null]
        .filter((part) => part !== null)
        .join(' '),
    );
    on(`${id}.rule`, (e) => `rule ${e.rule} ${e.phase} ${name(e.request.actor)}`);
    on(
      `${id}.stateChange`,
      (c) => `state ${c.status} ${c.change} ${c.reason.rule} ${name(c.actor)}`,
    );
  }, MODULE_ID);

export const stopRecording = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as any;
    for (const [hook, id] of g.__ces?.hooks ?? []) Hooks.off(hook, id);
    delete g.__ces;
  });

/** Ce que la page a relevé depuis le dernier appel. */
export const taken = (page: Page) =>
  page.evaluate(() => ((globalThis as any).__ces?.log.splice(0) ?? []) as string[]);
