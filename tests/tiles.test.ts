import { describe, expect, it } from 'vitest';
import { checkRule } from '../src/catalog/validate';
import { readInfusionData } from '../src/infusions/data';
import { fileLabel, sideWithin, toHalf, usualSide } from '../src/infusions/tiles';
import pack from '../packs-src/actions/illumination-simple-illusion.json';

describe('la taille de l’image', () => {
  it('propose 5 pieds, ou moins si la surge ne va pas jusque-là', () => {
    expect(usualSide(2.5)).toBe(2.5);
    expect(usualSide(10)).toBe(5);
  });
  it('ne dépasse jamais ce que permet la surge', () => {
    expect(sideWithin(20, 10)).toBe(10);
    expect(sideWithin(7.5, 10)).toBe(7.5);
  });
  it('illisible, prend le côté proposé', () => {
    for (const value of [NaN, 0, -3]) expect(sideWithin(value, 10)).toBe(5);
  });
});

it('l’image s’aligne à la demi-case', () => {
  expect([1010, 1030, 1080].map((x) => toHalf(x, 100))).toEqual([1000, 1050, 1100]);
});

describe('le nom d’un fichier', () => {
  it('se lit sans dossier, ni extension, ni tiret bas', () => {
    expect(fileLabel('objets/Vieux_tonneau.webp')).toBe('Vieux tonneau');
    expect(fileLabel('a/Une%20caisse.png?1234')).toBe('Une caisse');
    expect(fileLabel('a/100%.png')).toBe('100%');
  });
});

describe('le format', () => {
  const data = {
    id: 'i',
    author: 'Actor.a',
    surge: 'ill',
    target: 'location',
    points: 2,
    upkeep: {},
    progress: 0,
    last: null,
    location: 'Caisse',
  };
  const tile = 'Scene.s.Tile.t';
  it('lit la tuile d’une infusion de lieu, jamais avec une zone', () => {
    expect(readInfusionData({ ...data, tile })?.tile).toBe(tile);
    expect(readInfusionData({ ...data, tile: 3 })).toBeNull();
    expect(readInfusionData({ ...data, target: 'character', tile })).toBeNull();
    expect(readInfusionData({ ...data, tile, zone: 'Scene.s.Region.r' })).toBeNull();
  });
  const rule = (given: object) => ({ infuses: { surge: 'ill', into: ['location'], ...given } });
  it('valide l’action', () => {
    expect(() => checkRule(rule({ tile: {} }), 'x')).not.toThrow();
    expect(() => checkRule(rule({ tile: { img: 'a.png' } }), 'x')).not.toThrow();
    expect(() => checkRule(rule({ tile: true }), 'x')).toThrow(/tile/);
    expect(() => checkRule(rule({ tile: { img: '' } }), 'x')).toThrow(/tile/);
    expect(() => checkRule(rule({ tile: {}, into: ['self'] }), 'x')).toThrow(/location/);
    expect(() => checkRule(rule({ tile: {}, zone: {} }), 'x')).toThrow(/both/);
  });
  it('« Illusion simple » : 1 point par 10 minutes', () => {
    expect(pack.flags['cosmere-enhanced-system'].action.infuses).toEqual({
      surge: 'ill',
      into: ['location'],
      upkeep: { every: 10, units: 'minutes' },
      tile: {},
    });
  });
});
