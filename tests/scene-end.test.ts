import { describe, expect, it } from 'vitest';
import { BUILTIN } from '../src/catalog/builtin';
import { liftSceneStates } from '../src/rules/scene-end';
import { expiresOn, validDuration, wholeDuration } from '../src/states/expiry';

const SCENE_END = 'cosmere-enhanced-system.sceneEnd';
const effect = (id: string, ...statuses: string[]) => ({ id, statuses: new Set(statuses) });

describe('fin de scène', () => {
  it('retire les effets qui ne portent que des états de scène, et allège les autres', () => {
    const lifted = liftSceneStates([
      effect('a', 'empowered'),
      effect('b', 'determined', 'focused'),
      effect('c', 'empowered', 'prone'),
      effect('d', 'prone'),
      effect('e'),
    ]);
    // Determined et Focused ne sont pas liés à la scène : seule une durée les y fait finir.
    expect(lifted).toEqual({ delete: ['a'], update: [{ _id: 'c', statuses: ['prone'] }] });
  });

  it('est un événement qui finit une durée', () => {
    const duration = wholeDuration({ expiry: SCENE_END });
    expect(validDuration(duration)).toBe(true);
    const posed = { duration, start: wholeDuration({}) as never, reached: true };
    expect(expiresOn(posed, SCENE_END, {})).toBe(true);
    expect(expiresOn(posed, 'combatEnd', {})).toBe(false);
  });

  it('finit les états que la liste intégrée dit durer jusque-là', () => {
    const scene = Object.values(BUILTIN)
      .flat()
      .flatMap(({ applies = [] }) => applies)
      .filter(({ duration }) => duration?.expiry === SCENE_END);
    expect(new Set(scene.map(({ status }) => status))).toEqual(new Set(['determined', 'enhanced']));
  });
});
