import { describe, expect, it } from 'vitest';
import { sheetOff } from '../src/migration';
import { injuryTypes } from '../src/sheet/injury-types';
import { detached, enteredRate, plainSpeed } from '../src/sheet/rate';
import { valueOf } from '../src/sheet/value-dialog';

/** Une vitesse comme le système la prépare : `value` et `mode` sont des accesseurs non énumérables. */
function rate(data: {
  derived: number;
  override?: number | null;
  useOverride?: boolean;
  bonus?: number;
}) {
  const prepared = { override: null, useOverride: false, bonus: 0, ...data };
  return Object.defineProperties(prepared, {
    value: {
      get(this: typeof prepared) {
        return ((this.useOverride ? this.override : this.derived) ?? 0) + this.bonus;
      },
    },
    mode: {
      get(this: typeof prepared) {
        return this.useOverride ? 'override' : 'derived';
      },
      set(this: typeof prepared, mode: string) {
        this.useOverride = mode === 'override';
      },
    },
  }) as typeof prepared & { readonly value: number; mode: string };
}

describe('vitesse enregistrable', () => {
  it('part de la vitesse d’avant les états, pas de la moitié écrite en mémoire', () => {
    const slowed = rate({ derived: 13, override: 13 });
    const entered = enteredRate(slowed, { override: null, bonus: 0 }, 25);
    expect(entered).toEqual({ derived: 25, override: 25, bonus: 0 });
    expect(plainSpeed(slowed, entered)).toBe(25);
  });

  it('n’enregistre pas le bonus d’un effet', () => {
    const stoodUp = rate({ derived: 25, bonus: -5 });
    const entered = enteredRate(stoodUp, { override: null, bonus: 0 }, 20);
    expect(entered).toEqual({ derived: 25, override: 25, bonus: 0 });
    expect(plainSpeed(stoodUp, entered)).toBe(25);
  });

  it('garde la vitesse fixe et le bonus enregistrés', () => {
    const flying = rate({ derived: 0, override: 18, useOverride: true, bonus: 4 });
    const entered = enteredRate(flying, { override: 40, bonus: 4 }, 44);
    expect(entered).toEqual({ derived: 0, override: 40, bonus: 4 });
    expect(plainSpeed(flying, entered)).toBe(44);
  });

  it('la copie a les accesseurs du système et laisse le personnage intact', () => {
    const slowed = rate({ derived: 13 });
    const copy = detached(slowed, enteredRate(slowed, undefined, 25));
    expect(copy.value).toBe(25);
    copy.mode = 'override';
    copy.override = 30;
    expect([copy.value, slowed.value, slowed.useOverride]).toEqual([30, 13, false]);
    expect(Object.keys(copy).sort()).toEqual(['bonus', 'derived', 'override', 'useOverride']);
  });
});

describe('fenêtre d’un état à valeur', () => {
  it('rend la valeur au format de l’API', () => {
    expect(valueOf('afflicted', { formula: '1d4', damageType: 'vital' })).toEqual({
      formula: '1d4',
      damageType: 'vital',
    });
    expect(valueOf('enhanced', { amount: '2', attribute: 'spd' })).toEqual({
      amount: 2,
      attribute: 'spd',
    });
    expect(valueOf('depleted', { power: 'Vol' })).toEqual({ power: 'Vol' });
  });
});

describe('blessure de Shardblade', () => {
  const line = (low: number, high: number) => ({ range: [low, high] as [number, number] });

  it('déduit le type du rang dans la table', () => {
    const [flesh, death, permanent] = [line(16, 99), line(-99, 5), line(6, 15)];
    const types = injuryTypes([flesh, death, permanent])!;
    expect([types.get(death), types.get(permanent), types.get(flesh)]).toEqual([
      'death',
      'permanent_injury',
      'flesh_wound',
    ]);
  });

  it('refuse une table d’une autre forme', () => {
    expect(injuryTypes([line(1, 10), line(11, 20)])).toBeNull();
  });
});

describe('reprise des réglages de la fiche', () => {
  const cards = 'cosmere-advanced-cards';
  const off = (stored: Record<string, unknown>, active = true) =>
    sheetOff({ active: () => active, stored: (key) => stored[key] });
  const both = { [`${cards}.valuedConditions`]: false, [`${cards}.shardbladeInjury`]: false };

  it('coupe les greffes seulement si les deux l’étaient', () => {
    expect(off(both)).toBe(true);
    expect(off({ [`${cards}.valuedConditions`]: false })).toBe(false);
    expect(off({})).toBe(false);
    expect(off(both, false)).toBe(false);
  });
});
