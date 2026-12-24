import { describe, expect, it } from 'vitest';
import { tokenFlags } from '../src/migration';
import {
  asRecord,
  limitedSight,
  restoredSight,
  sameSight,
  sensesLimit,
  snapshot,
} from '../src/vision/sight';

describe('vision d’un Disoriented', () => {
  it('lit le rayon des sens, sauf sens non limités ou non affectés', () => {
    expect(sensesLimit({ range: { value: 10 } })).toBe(10);
    expect(sensesLimit({ range: 5 })).toBe(5);
    expect(sensesLimit({ range: { value: Number.MAX_SAFE_INTEGER } })).toBeNull();
    expect(sensesLimit({ range: { value: 10 }, obscuredAffected: false })).toBeNull();
    expect(sensesLimit(undefined)).toBeNull();
  });

  it('borne la vue et chaque mode au rayon, et remet les valeurs d’origine', () => {
    const source = {
      sight: { enabled: false, range: 60 },
      detectionModes: [
        { id: 'feelTremor', enabled: true, range: 30 },
        { id: 'seeAll', range: null },
      ],
    };
    const original = snapshot(source, undefined);
    const limited = limitedSight(original, 10);
    expect(limited).toEqual({
      'sight.enabled': true,
      'sight.range': 10,
      detectionModes: [
        { id: 'feelTremor', enabled: true, range: 10 },
        { id: 'seeAll', range: 10 },
        { id: 'lightPerception', enabled: true, range: 10 },
      ],
    });
    expect(restoredSight(original, undefined)).toEqual({
      'sight.enabled': false,
      'sight.range': 60,
      detectionModes: source.detectionModes,
    });
    expect(sameSight(source, limited)).toBe(false);
    expect(
      sameSight(
        { sight: { enabled: true, range: 10 }, detectionModes: limited.detectionModes },
        limited,
      ),
    ).toBe(true);
  });

  it('ne dépasse pas une portée plus courte choisie à la main', () => {
    expect(
      limitedSight(snapshot({ sight: { enabled: true, range: 5 } }, undefined), 10)['sight.range'],
    ).toBe(5);
  });

  it('suit la portée du système quand le jeton la suivait', () => {
    const original = snapshot({ sight: { enabled: true, range: 20 } }, 20);
    expect(original.followsSenses).toBe(true);
    expect(limitedSight(original, 10)['sight.range']).toBe(10);
    // Les sens ont changé pendant l'état : la portée du système d'aujourd'hui.
    expect(restoredSight(original, 30)['sight.range']).toBe(30);
  });

  it('borne les modes rangés par identifiant (Foundry 14), et y convertit ceux gardés en liste', () => {
    const original = snapshot(
      { sight: { enabled: true, range: null }, detectionModes: { feelTremor: { range: 30 } } },
      undefined,
    );
    expect(limitedSight(original, 10).detectionModes).toEqual({
      feelTremor: { range: 10 },
      lightPerception: { enabled: true, range: 10 },
    });
    const kept = snapshot({ detectionModes: [{ id: 'feelTremor', range: 30 }] }, undefined);
    expect(asRecord(kept).detectionModes).toEqual({ feelTremor: { range: 30 } });
  });
});

describe('drapeau de vision d’Advanced Encounters', () => {
  const removal = () => ({ key: (name: string) => `-=${name}`, value: null });
  const old = {
    original: { sightEnabled: false, sightRange: null, detectionModes: [] },
    limit: 10,
  };

  it('passe au socle, sauf si le socle a déjà le sien', () => {
    const theirs = { 'cosmere-advanced-encounters': { disorientedVision: old } };
    expect(tokenFlags({ flags: theirs }, removal)).toEqual({
      'cosmere-advanced-encounters': { '-=disorientedVision': null },
      'cosmere-enhanced-system': { disorientedVision: old },
    });
    const ours = { 'cosmere-enhanced-system': { disorientedVision: { ...old, limit: 5 } } };
    expect(tokenFlags({ flags: { ...theirs, ...ours } }, removal)).toEqual({
      'cosmere-advanced-encounters': { '-=disorientedVision': null },
    });
    expect(tokenFlags({ flags: {} }, removal)).toBeNull();
  });
});
