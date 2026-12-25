import { afterEach, describe, expect, it, vi } from 'vitest';
import { hooks } from '../src/foundry/environment';

/** Comme `Hooks` de Foundry : ses méthodes lisent des champs privés, donc ne marchent pas détachées de la classe. */
class FoundryHooks {
  static #names: string[] = [];
  static on(name: string) {
    return this.#names.push(name);
  }
  static once(name: string) {
    return this.#names.push(name);
  }
  static callAll(name: string) {
    return this.#names.includes(name);
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('hooks()', () => {
  it('marche aussi quand ses méthodes en sont détachées, comme le Hooks de Foundry l’exige', () => {
    vi.stubGlobal('Hooks', FoundryHooks);
    const { on, once, callAll } = hooks();
    expect(() => on('a', () => {})).not.toThrow();
    expect(() => once('b', () => {})).not.toThrow();
    expect(callAll('a')).toBe(true);
  });
});
