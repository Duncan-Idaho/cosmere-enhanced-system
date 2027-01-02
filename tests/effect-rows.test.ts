// Sous quel titre la fiche montre un effet, et lesquels n'y ont pas de ligne (#139).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectDocument } from '../src/foundry/types';
import { hasRow, isStored, lasts, listOf } from '../src/sheet/effect-rows';
import { MODULE_ID } from '../src/constants';

const infusion = (more: object = {}) => ({
  id: 'abc',
  author: 'Actor.a',
  surge: 'grv',
  target: 'character',
  points: 3,
  upkeep: {},
  progress: 0,
  last: null,
  ...more,
});

interface Given {
  id?: string;
  active?: boolean;
  statuses?: string[];
  transfer?: boolean;
  on?: 'Actor' | 'Item';
  flags?: object;
  duration?: object;
}

const effect = ({ on = 'Actor', statuses = [], flags = {}, duration = {}, ...more }: Given = {}) =>
  ({
    id: 'essai',
    uuid: 'Actor.b.ActiveEffect.essai',
    active: true,
    transfer: true,
    statuses: new Set(statuses),
    flags: { [MODULE_ID]: flags },
    parent: { documentName: on, uuid: 'Actor.b', name: 'Porteur' },
    _source: { disabled: false, duration },
    ...more,
  }) as unknown as EffectDocument;

/** La même durée, là où chaque génération la range. */
const timed = (generation: number, duration: object) =>
  generation < 14 ? { flags: { duration } } : { duration };

afterEach(() => vi.unstubAllGlobals());

describe.each([13, 14])('la liste d’un effet, en Foundry %i', (generation) => {
  beforeEach(() => vi.stubGlobal('game', { release: { generation } }));

  it('une durée ou de l’investiture : temporaire', () => {
    expect(listOf(effect())).toBe('passive');
    expect(listOf(effect(timed(generation, { expiry: 'turnStart' })))).toBe('temporary');
    expect(listOf(effect(timed(generation, { value: 2, units: 'rounds' })))).toBe('temporary');
    expect(listOf(effect({ flags: { infusion: infusion() } }))).toBe('temporary');
    const own = infusion({ target: 'self', points: null });
    expect(listOf(effect({ flags: { infusion: own } }))).toBe('temporary');
    expect(listOf(effect({ on: 'Item', flags: { infusion: infusion({ target: 'item' }) } }))).toBe(
      'temporary',
    );
  });

  it('une durée écrite dans la fenêtre de Foundry 13', () => {
    expect(lasts(effect({ duration: { rounds: 3 } }))).toBe(true);
    expect(lasts(effect({ duration: { rounds: null, seconds: null } }))).toBe(false);
  });

  it('coupé : inactif, même infusé', () => {
    expect(listOf(effect({ active: false }))).toBe('inactive');
    expect(listOf(effect({ active: false, flags: { infusion: infusion() } }))).toBe('inactive');
  });

  it('un état simple reste dans son panneau ; avec une durée ou une infusion, il a sa ligne', () => {
    const prone = { id: 'condprone0000000', statuses: ['prone'] };
    expect(hasRow(effect(prone))).toBe(false);
    // Un état à valeur a un identifiant quelconque.
    expect(hasRow(effect({ statuses: ['enhanced'], flags: { definition: 1 } }))).toBe(false);
    expect(hasRow(effect({ ...prone, ...timed(generation, { expiry: 'turnEnd' }) }))).toBe(true);
    expect(hasRow(effect({ ...prone, flags: { infusion: infusion() } }))).toBe(true);
    // Un pouvoir qui donne un état, écrit à la main.
    expect(hasRow(effect({ statuses: ['prone'] }))).toBe(true);
  });

  it('l’infusion d’un lieu n’a pas de ligne', () => {
    const place = infusion({ target: 'location', location: 'Porte' });
    expect(hasRow(effect({ flags: { infusion: place } }))).toBe(false);
  });

  it('l’effet qu’une action pose à l’usage n’agit pas lui-même', () => {
    const stored = { on: 'Item', flags: { apply: { target: 'self' } } } as const;
    expect(isStored(effect({ ...stored, transfer: false }))).toBe(true);
    expect(isStored(effect(stored))).toBe(false);
    expect(isStored(effect({ on: 'Item', transfer: false }))).toBe(false);
    expect(isStored(effect({ flags: { apply: {} }, transfer: false }))).toBe(false);
  });
});
