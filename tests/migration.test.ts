import { describe, expect, it } from 'vitest';
import { takeover } from '../src/migration';

const CARDS = 'cosmere-advanced-cards';
const ENCOUNTERS = 'cosmere-advanced-encounters';
const SPHERES = 'cosmere-stormlight-spheres';

/** Un monde : les modules actifs et leurs réglages enregistrés. */
const world = (active: string[], stored: Record<string, unknown> = {}) =>
  takeover({ active: (id) => active.includes(id), stored: (key) => stored[key] });

const auto = (...rules: string[]) => Object.fromEntries(rules.map((rule) => [rule, 'auto']));

describe('reprise des anciens réglages', () => {
  it('ne reprend rien sans module d’origine, même avec des réglages restés en base', () => {
    expect(world([], { [`${CARDS}.standUp`]: true })).toEqual({});
  });

  it('prend la valeur d’origine d’un réglage jamais enregistré', () => {
    expect(world([CARDS])).toEqual(
      auto('action.use', 'braced.end', 'exhausted.longRest', 'injury.state', 'stance.combatEnd'),
    );
    expect(world([ENCOUNTERS])).toEqual(
      auto('surprised.turnEnd', 'afflicted.turnEnd', 'empowered.refill'),
    );
    expect(world([SPHERES])).toEqual(auto('empowered.rest'));
  });

  it('suit les réglages enregistrés', () => {
    expect(
      world([CARDS, ENCOUNTERS, SPHERES], {
        [`${CARDS}.conditions`]: false,
        [`${CARDS}.standUp`]: false,
        [`${CARDS}.injuryEffect`]: false,
        [`${CARDS}.stancesEndWithCombat`]: false,
        [`${ENCOUNTERS}.conditionsApplyToActions`]: false,
        [`${ENCOUNTERS}.afflictedDamage`]: false,
        [`${ENCOUNTERS}.empoweredRefillInvestiture`]: false,
        [`${ENCOUNTERS}.disorientedVision`]: true,
        [`${SPHERES}.restEmpowered`]: 'never',
      }),
    ).toEqual(auto('disoriented.vision'));
  });

  it('met en auto ce qu’une des sources faisait', () => {
    expect(world([CARDS], { [`${CARDS}.standUp`]: false })['action.use']).toBe('auto');
    expect(world([CARDS], { [`${CARDS}.conditions`]: false })['action.use']).toBe('auto');
  });

  it('ne finit les postures avec le combat que si les postures sont actives', () => {
    expect(world([CARDS], { [`${CARDS}.stances`]: false })['stance.combatEnd']).toBeUndefined();
  });

  it('laisse en manuel un Empowered retiré au repos long seulement', () => {
    expect(world([SPHERES], { [`${SPHERES}.restEmpowered`]: 'long' })).toEqual({});
    expect(world([SPHERES], { [`${SPHERES}.restEmpowered`]: 'both' })).toEqual(
      auto('empowered.rest'),
    );
  });
});
