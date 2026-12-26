// Retirer le talent Érudition doit défaire ses choix (#59) : la règle « retiré du personnage » du Handbook appelle sa macro
// sans le personnage.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { registerErudition } from '../src/foundry/handbook-erudition';

const HANDBOOK = 'cosmere-rpg-stormlight-handbook';
const BROKEN = 'stormlightHandbook.macros.talents.erudition.clear()';

const listeners = new Map<string, (...args: unknown[]) => void>();
const clear = vi.fn((actor?: object) =>
  actor ? Promise.resolve() : Promise.reject(new Error("reading 'getFlag'")),
);
const choose = vi.fn();
const actor = { documentName: 'Actor' };

const talent = (command: string, event = 'remove-from-actor', parent: object | null = actor) => ({
  parent,
  system: { events: [{ event, handler: { type: 'execute-macro', macro: { command } } }] },
});

const macros = () =>
  (globalThis as unknown as { stormlightHandbook: { macros: Record<string, never> } })
    .stormlightHandbook.macros['talents']!['erudition'] as unknown as {
    clear(actor?: object): Promise<void>;
    choose: unknown;
  };
const remove = (item: object, user = 'me') => listeners.get('deleteItem')!(item, {}, user);

function start({ active = true } = {}) {
  const on = (name: string, handler: (...args: unknown[]) => void) => listeners.set(name, handler);
  vi.stubGlobal('Hooks', { on, once: on });
  vi.stubGlobal('game', { user: { id: 'me' }, modules: new Map([[HANDBOOK, { active }]]) });
  vi.stubGlobal('CONFIG', {});
  registerErudition();
  // Le Handbook pose sa globale à `init`, après le nôtre ; son espace de noms est gelé.
  vi.stubGlobal('stormlightHandbook', {
    macros: { talents: Object.freeze({ erudition: Object.freeze({ clear, choose }) }) },
  });
  listeners.get('ready')!();
}

beforeEach(() => {
  listeners.clear();
  clear.mockClear();
});
afterEach(() => void vi.unstubAllGlobals());

describe('talent Érudition du Stormlight Handbook', () => {
  test('retiré, ses choix sont défaits pour le personnage, par celui qui le retire', () => {
    start();
    remove(talent(BROKEN));
    expect(clear.mock.calls).toEqual([[actor]]);
  });

  test("retiré par un autre client : ce n'est pas à nous", () => {
    start();
    remove(talent(BROKEN), 'other');
    expect(clear).not.toHaveBeenCalled();
  });

  test("l'appel sans personnage de la règle ne fait plus rien, sans erreur", async () => {
    start();
    await expect(macros().clear()).resolves.toBeUndefined();
    expect(clear).not.toHaveBeenCalled();
    await macros().clear(actor);
    expect(clear.mock.calls).toEqual([[actor]]);
    expect(macros().choose).toBe(choose);
  });

  test('une règle qui passe le personnage fait le travail elle-même', () => {
    start();
    remove(talent('stormlightHandbook.macros.talents.erudition.clear(actor)'));
    remove(talent(BROKEN, 'add-to-actor'));
    remove(talent(BROKEN, 'remove-from-actor', null));
    remove({ parent: actor, system: {} });
    expect(clear).not.toHaveBeenCalled();
  });

  test('sans le Handbook, rien', () => {
    start({ active: false });
    remove(talent(BROKEN));
    expect(clear).not.toHaveBeenCalled();
    expect(macros().clear).toBe(clear);
  });
});
