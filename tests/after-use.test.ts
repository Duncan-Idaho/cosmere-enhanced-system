import { describe, expect, it, vi } from 'vitest';
import { afterNonActionUse, type User } from '../src/sheet/after-use';

const item = (action: boolean) => ({ name: 'x', isAction: () => action }) as never;

function wrapped() {
  const useItem = vi.fn(async () => 'résultat');
  const prototype = { useItem } as unknown as User;
  const after = vi.fn();
  afterNonActionUse(prototype, after);
  return { prototype, useItem, after };
}

describe('usage de ce qui n’est pas une action', () => {
  it('suit l’usage du système, une fois, avec qui l’utilise', async () => {
    const { prototype, useItem, after } = wrapped();
    const actor = {} as never;
    const talent = item(false);
    const options = { rollMode: 'gmroll' };
    expect(await prototype.useItem.call(actor, talent, options)).toBe('résultat');
    expect(useItem).toHaveBeenCalledExactlyOnceWith(talent, options);
    expect(after).toHaveBeenCalledExactlyOnceWith(actor, talent);
  });

  it('laisse une action, que le système annonce lui-même', async () => {
    const { prototype, after } = wrapped();
    await prototype.useItem.call({} as never, item(true));
    expect(after).not.toHaveBeenCalled();
  });
});
