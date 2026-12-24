import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StateInstance, StatusId } from '../src/api/types';
import { fingerprint, sha256 } from '../src/catalog/fingerprint';
import {
  addChange,
  contributionChanges,
  type EffectChange,
  readContributions,
} from '../src/states/contributions';
import { DEFINITIONS, STATUS_IDS } from '../src/states/definitions';
import { diffStates, snapshotOf } from '../src/states/diff';
import { buildValue, isValued, readValue } from '../src/states/values';

const vocabulary = {
  attributes: { str: 'Force', spd: 'Rapidité' },
  damageTypes: { vital: 'Vital', energy: 'Énergie' },
};

describe('définitions', () => {
  it('couvrent les 22 états du système et Braced', () => {
    expect(STATUS_IDS).toHaveLength(23);
    expect(new Set(STATUS_IDS).size).toBe(23);
  });

  it('se relisent telles quelles dans un effet, dans les deux générations', () => {
    for (const { status, changes } of Object.values(DEFINITIONS)) {
      for (const generation of [13, 14]) {
        const invalid: EffectChange[] = [];
        const written = contributionChanges(changes, generation);
        expect(
          readContributions(written, (change) => invalid.push(change)),
          status,
        ).toEqual(changes);
        expect(invalid).toEqual([]);
      }
    }
  });

  it('annoncent les états à valeur que le format connaît', () => {
    for (const { status, valued } of Object.values(DEFINITIONS)) {
      expect(isValued(status), status).toBe(valued);
    }
  });
});

describe('changements d’effet', () => {
  const key = 'flags.cosmere-enhanced-system.speed';

  it('prennent la forme de la génération', () => {
    expect(addChange(13, key, { kind: 'half' })).toEqual({
      key,
      mode: 2,
      value: '{"kind":"half"}',
    });
    expect(addChange(14, key, { kind: 'half' })).toEqual({
      key,
      type: 'add',
      value: { kind: 'half' },
    });
  });

  it('acceptent une liste et ignorent, en le signalant, ce qui est illisible', () => {
    const invalid: unknown[] = [];
    const read = readContributions(
      [
        { key, value: '[{"kind":"half"},{"kind":"none","modes":["fly"]}]' },
        { key, value: '{"kind":"double"}' },
        { key, value: 'pas du JSON' },
        { key: 'flags.cosmere-enhanced-system.rolls', value: '{"kind":"penalty"}' },
        { key: 'system.movement.walk.rate.bonus', value: '-5' },
      ],
      ({ value }) => invalid.push(value),
    );
    expect(read).toEqual({ speed: [{ kind: 'half' }, { kind: 'none', modes: ['fly'] }] });
    expect(invalid).toEqual(['{"kind":"double"}', 'pas du JSON', '{"kind":"penalty"}']);
  });
});

describe('valeurs', () => {
  const read = (status: StatusId, name: string, flag?: unknown, changes: EffectChange[] = []) =>
    readValue(status, { name, flag, changes }, vocabulary);

  it('s’écrivent dans l’effet et se relisent', () => {
    const afflicted = { formula: '1d4', damageType: 'vital' };
    expect(buildValue('afflicted', { formula: ' 1d4 ', damageType: 'vital' }, vocabulary)).toEqual({
      bracket: '1d4 vital',
      flag: afflicted,
    });
    expect(read('afflicted', 'Autre nom', afflicted)).toEqual(afflicted);

    const { bracket, change } = buildValue(
      'diminished',
      { attribute: 'str', amount: 2 },
      vocabulary,
    )!;
    expect([bracket, change]).toEqual([
      '−2 Force',
      { key: 'system.attributes.str.bonus', value: -2 },
    ]);
    expect(read('diminished', 'x', undefined, [change!])).toEqual({ attribute: 'str', amount: 2 });
  });

  it('refusent une saisie incomplète ou inconnue', () => {
    expect(buildValue('afflicted', { formula: '1d4', damageType: 'x' }, vocabulary)).toBeNull();
    expect(buildValue('enhanced', { attribute: 'str', amount: 0 }, vocabulary)).toBeNull();
    expect(buildValue('depleted', { power: ' ' }, vocabulary)).toBeNull();
    expect(buildValue('depleted', undefined, vocabulary)).toBeNull();
  });

  it('se lisent dans le nom d’un effet écrit à la main, en repli seulement', () => {
    expect(read('afflicted', 'Afflicted [1d4 Énergie]')).toEqual({
      formula: '1d4',
      damageType: 'energy',
    });
    expect(
      read('afflicted', 'Afflicted [2d6 vital]', { formula: '1', damageType: 'vital' }),
    ).toEqual({ formula: '1', damageType: 'vital' });
    expect(read('enhanced', 'Enhanced [+2 Rapidité]')).toEqual({ attribute: 'spd', amount: 2 });
    expect(read('depleted', 'Depleted [Pouvoir]')).toEqual({ power: 'Pouvoir' });
  });

  it('sont vides pour un état posé sans valeur, nulles pour un état qui n’en a pas', () => {
    expect(read('afflicted', 'Afflicted')).toEqual({ formula: '', damageType: '' });
    expect(read('prone', 'Prone')).toBeNull();
  });
});

describe('relevés', () => {
  const instance = (over: Partial<StateInstance> = {}): StateInstance => ({
    status: 'prone',
    effect: 'Actor.a.ActiveEffect.1',
    label: 'Prone',
    carrier: { type: 'actor', uuid: 'Actor.a', name: 'A' },
    origin: null,
    level: 1,
    value: null,
    duration: { value: null, units: 'seconds', expiry: null },
    start: { combat: null, combatant: null, round: null, turn: null, time: null },
    active: true,
    removable: true,
    ...over,
  });
  const diff = (before: StateInstance[], after: StateInstance[]) =>
    diffStates(snapshotOf(before), snapshotOf(after)).map(
      ({ status, change, wasActive, isActive }) => [status, change, wasActive, isActive],
    );

  it('disent ce qui a changé, et si le personnage a encore l’état', () => {
    const second = instance({ effect: 'Actor.a.Item.i.ActiveEffect.2', removable: false });
    expect(diff([], [instance()])).toEqual([['prone', 'applied', false, true]]);
    expect(diff([instance(), second], [second])).toEqual([['prone', 'removed', true, true]]);
    expect(diff([instance()], [instance({ active: false })])).toEqual([
      ['prone', 'suspended', true, false],
    ]);
    const tired = (level: number) => instance({ status: 'exhausted', level });
    expect(diff([tired(2)], [tired(1)])).toEqual([['exhausted', 'level', true, true]]);
    expect(diff([instance()], [instance({ label: 'Autre nom' })])).toEqual([]);
  });
});

describe('empreintes', () => {
  it('sont le SHA-256 de l’identifiant préfixé', () => {
    for (const text of ['', 'é', 'a'.repeat(55), 'a'.repeat(64), 'b'.repeat(200)]) {
      expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
    expect(fingerprint('x')).toBe(sha256('cosmere-enhanced-system/catalog:x'));
  });
});
