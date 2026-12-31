import { describe, expect, it } from 'vitest';
import { checkRule } from '../src/catalog/validate';
import { readInfusionData } from '../src/infusions/data';
import {
  catches,
  enteredRegions,
  isEnterTest,
  isZoneRule,
  regionFate,
  surgeSize,
  zoneSide,
} from '../src/infusions/zones';
import { partition } from '../src/rules/action-use';

describe('la taille de la zone', () => {
  it('suit les rangs de la surge', () => {
    expect([1, 2, 3, 4, 5].map(surgeSize)).toEqual([2.5, 5, 10, 15, 20]);
  });
  it('reste dans la table', () => {
    expect(surgeSize(0)).toBe(2.5);
    expect(surgeSize(9)).toBe(20);
  });
  it('prend le côté écrit, et le multiplie', () => {
    expect(zoneSide({}, 3)).toBe(10);
    expect(zoneSide({ scale: 2 }, 3)).toBe(20);
    expect(zoneSide({ feet: 5 }, 3)).toBe(5);
    expect(zoneSide(undefined, 2)).toBe(5);
  });
});

describe('entrer dans une zone', () => {
  it('ne compte que les régions nouvelles', () => {
    expect(enteredRegions(['a'], ['a', 'b'])).toEqual(['b']);
    expect(enteredRegions(['a', 'b'], ['a'])).toEqual([]);
    expect(enteredRegions([], [])).toEqual([]);
  });
  it('ne prend ni l’auteur, ni deux fois, ni un immunisé, ni un jeton sans personnage', () => {
    const free = { actor: 'Actor.b', held: false, immune: false };
    expect(catches('Actor.a', free)).toBe(true);
    expect(catches('Actor.b', free)).toBe(false);
    expect(catches('Actor.a', { ...free, held: true })).toBe(false);
    expect(catches('Actor.a', { ...free, immune: true })).toBe(false);
    expect(catches('Actor.a', { ...free, actor: null })).toBe(false);
  });
});

describe('ce qu’il reste d’une région', () => {
  const uuid = 'Scene.s.Region.r';
  it('garde la zone de son infusion', () => {
    expect(regionFate({ uuid, infusion: 'i', zone: uuid, awaited: false })).toBe('keep');
  });
  it('retire celle dont l’infusion n’est plus', () => {
    expect(regionFate({ uuid, infusion: 'i', zone: null, awaited: false })).toBe('remove');
  });
  it('retire la copie d’une scène : l’infusion désigne l’originale', () => {
    expect(regionFate({ uuid, infusion: 'i', zone: 'Scene.o.Region.r', awaited: false })).toBe(
      'remove',
    );
    expect(regionFate({ uuid, infusion: 'i', zone: undefined, awaited: false })).toBe('remove');
  });
  it('garde celle qui attend sa pose, pas celle dont la pose n’a pas eu lieu', () => {
    expect(regionFate({ uuid, zone: null, awaited: true })).toBe('keep');
    expect(regionFate({ uuid, zone: null, awaited: false })).toBe('remove');
  });
});

describe('le format', () => {
  const data = {
    id: 'i',
    author: 'Actor.a',
    surge: 'adh',
    target: 'location',
    points: 2,
    upkeep: {},
    progress: 0,
    last: null,
    location: 'Piège',
  };
  it('lit la zone d’une infusion', () => {
    expect(readInfusionData({ ...data, zone: 'Scene.s.Region.r' })?.zone).toBe('Scene.s.Region.r');
    expect(readInfusionData({ ...data, zone: 3 })).toBeNull();
    expect(readInfusionData({ ...data, target: 'character', zone: 'Scene.s.Region.r' })).toBeNull();
  });
  it('valide zone et test', () => {
    expect(isZoneRule({})).toBe(true);
    expect(isZoneRule({ feet: 5, scale: 2 })).toBe(true);
    expect(isZoneRule({ feet: 0 })).toBe(false);
    expect(isZoneRule(true)).toBe(false);
    expect(isEnterTest({ skill: 'agi', versus: 'abr' })).toBe(true);
    expect(isEnterTest({ skill: 'agi' })).toBe(false);
  });
  const rule = (applies: object[], zone: unknown = {}) => ({
    infuses: { surge: 'adh', into: ['location'], zone },
    applies,
  });
  const enter = { target: 'targets', on: 'enter', status: 'prone' };
  it('accepte un effet à l’entrée, avec ou sans test', () => {
    expect(() => checkRule(rule([enter]), 'x')).not.toThrow();
    const test = { skill: 'agi', versus: 'abr' };
    expect(() => checkRule(rule([{ ...enter, test }]), 'x')).not.toThrow();
  });
  it('refuse un test hors de l’entrée, un test illisible, une zone illisible', () => {
    const test = { skill: 'agi', versus: 'abr' };
    expect(() => checkRule(rule([{ ...enter, on: 'use', test }]), 'x')).toThrow(/test/);
    expect(() => checkRule(rule([{ ...enter, test: { skill: 'agi' } }]), 'x')).toThrow(/test/);
    expect(() => checkRule(rule([enter], { feet: -1 }), 'x')).toThrow(/zone/);
  });
  it('refuse un effet à l’entrée sans zone, ou qui vise soi', () => {
    expect(() => checkRule({ applies: [enter] }, 'x')).toThrow(/enter/);
    expect(() => checkRule(rule([{ ...enter, target: 'self' }]), 'x')).toThrow(/enter/);
  });
  it('ne pose pas à l’usage l’effet de l’entrée', () => {
    const parts = partition(rule([enter]) as never, {
      from: 'item',
      systemId: 'x',
      announce: false,
    });
    expect(parts.follow.applies).toEqual([]);
    expect(parts.offered.applies).toEqual([]);
  });
});
