// `range`, `openReinfuse` et `openRecover` : quelle infusion est acceptée, et ce qui est appelé.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { infusions } from '../src/api/infusions';

const fake = vi.hoisted(() => ({
  author: { isOwner: true },
  listed: [] as { id: string; parent?: string; points: number | null }[],
  reachOf: vi.fn(() => ({ distance: 10, blocked: true })),
  reinfuseBy: vi.fn(),
  recoverWindow: vi.fn(),
  report: vi.fn(),
}));

vi.mock('../src/foundry/infusions/api', () => ({ infusionsApi: {} }));
vi.mock('../src/foundry/infusions/range', () => ({ reachOf: fake.reachOf }));
vi.mock('../src/foundry/infusions/reinfuse', () => ({ reinfuseBy: fake.reinfuseBy }));
vi.mock('../src/foundry/infusions/report', () => ({ report: fake.report }));
vi.mock('../src/sheet/recover', () => ({ recoverWindow: fake.recoverWindow }));
vi.mock('../src/foundry/infusions/read', () => ({
  actorAt: () => fake.author,
  findInfusion: (id: string) => fake.listed.find((each) => each.id === id) ?? null,
  infusionsBy: () => fake.listed,
  pointsOf: ({ id, parent }: { id: string; parent?: string }) =>
    fake.listed.find((each) => each.id === (parent ?? id))!.points,
}));

const root = { id: 'a', points: 2 };
const child = { id: 'b', parent: 'a', points: null };
const own = { id: 'c', points: null };

beforeEach(() => {
  vi.clearAllMocks();
  fake.author.isOwner = true;
  fake.listed = [root, child, own];
});

describe('portée et fenêtres', () => {
  it('juge le porteur de l’infusion nommée, origine ou cible en plus', () => {
    expect(infusions.range('a', 'recover')).toEqual({ distance: 10, blocked: true });
    infusions.range('b', 'reinfuse');
    expect(fake.reachOf.mock.calls).toEqual([
      [fake.author, root, 'recover'],
      [fake.author, child, 'reinfuse'],
    ]);
  });

  it('rend null pour un identifiant inconnu ou sans points', () => {
    expect([infusions.range('z', 'recover'), infusions.range('c', 'reinfuse')]).toEqual([
      null,
      null,
    ]);
  });

  it('ouvre les fenêtres sur cette infusion', async () => {
    await infusions.openReinfuse('b');
    await infusions.openRecover('a');
    expect(fake.reinfuseBy).toHaveBeenCalledExactlyOnceWith(fake.author, child);
    expect(fake.recoverWindow).toHaveBeenCalledExactlyOnceWith(fake.author, [root]);
  });

  it('n’ouvre rien, et le dit, sans infusion à points ou sans droit', async () => {
    await infusions.openReinfuse('c');
    fake.author.isOwner = false;
    await infusions.openRecover('a');
    expect(fake.reinfuseBy).not.toHaveBeenCalled();
    expect(fake.recoverWindow).not.toHaveBeenCalled();
    expect(fake.report.mock.calls).toEqual([
      [{ ok: false, refused: 'invalid' }],
      [{ ok: false, refused: 'noRight' }],
    ]);
  });
});
