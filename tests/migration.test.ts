import { describe, expect, it } from 'vitest';
import {
  bossTurns,
  convertCommand,
  convertedId,
  effectFlags,
  stanceTakeover,
  takeover,
  longRestOnly,
  pendingOrigins,
  unveiledDescription,
  settingsTakeover,
  readsText,
  surprisedAtCombat,
  untouched,
} from '../src/migration';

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

describe('tour d’un boss où Afflicted agit', () => {
  const turns = (active: string[], value?: unknown) =>
    bossTurns({
      active: (id) => active.includes(id),
      stored: (key) => (key === `${ENCOUNTERS}.afflictedBossTurns` ? value : undefined),
    });

  it('reprend le choix enregistré d’Advanced Encounters actif', () => {
    expect(turns([ENCOUNTERS], 'both')).toBe('both');
    expect(turns([ENCOUNTERS], 'fast')).toBe('fast');
  });

  it('laisse le défaut sans module actif, sans valeur ou avec une valeur inconnue', () => {
    expect(turns([], 'both')).toBeUndefined();
    expect(turns([ENCOUNTERS])).toBeUndefined();
    expect(turns([ENCOUNTERS], 'never')).toBeUndefined();
  });
});

describe('choix repris', () => {
  const old = (active: string[], stored: Record<string, unknown>) => ({
    active: (id: string) => active.includes(id),
    stored: (key: string) => stored[key],
  });

  it('du module actif seulement, quand la valeur diffère du défaut', () => {
    const spheres = (value: string) => ({ [`${SPHERES}.restEmpowered`]: value });
    expect(longRestOnly(old([SPHERES], spheres('long')))).toBe(true);
    expect(longRestOnly(old([SPHERES], spheres('both')))).toBe(false);
    expect(longRestOnly(old([], spheres('long')))).toBe(false);
    const cards = { [`${CARDS}.injurySurprised`]: 'combat' };
    expect(surprisedAtCombat(old([CARDS], cards))).toBe(true);
    expect(surprisedAtCombat(old([CARDS], {}))).toBe(false);
    expect(surprisedAtCombat(old([], cards))).toBe(false);
  });

  it('un réglage changé par le MJ depuis la reprise est reconnu', () => {
    const taken = { 'braced.end': 'auto' } as const;
    expect(untouched({ default: 'manual', rules: { ...taken } }, taken)).toBe(true);
    expect(untouched({ default: 'manual', rules: {} }, taken)).toBe(false);
    expect(untouched({ default: 'auto', rules: { ...taken } }, taken)).toBe(false);
    expect(untouched({ default: 'manual', rules: { ...taken, 'speed.net': 'auto' } }, taken)).toBe(
      false,
    );
  });
});

describe('drapeaux d’effet de cosmere-advanced-cards', () => {
  const removal = () => ({ key: (name: string) => `-=${name}`, value: null });
  const convert = (status: string, flags: Record<string, Record<string, unknown>>) =>
    effectFlags({ statuses: new Set([status]), flags }, removal);
  const value = { formula: '1d4', damageType: 'vital' };

  it('passent au socle pour un montant, et s’en vont sinon', () => {
    expect(convert('afflicted', { [CARDS]: { value } })).toEqual({
      [CARDS]: { '-=value': null },
      'cosmere-enhanced-system': { value },
    });
    expect(convert('enhanced', { [CARDS]: { value: { amount: 1, attribute: 'str' } } })).toEqual({
      [CARDS]: { '-=value': null },
    });
    expect(convert('braced', { [CARDS]: { braced: true } })).toEqual({
      [CARDS]: { '-=braced': null },
    });
  });

  it('ne touchent pas un effet sans eux, ni un montant du socle', () => {
    expect(convert('prone', {})).toBeNull();
    const ours = { formula: '2d6', damageType: 'energy' };
    expect(
      convert('afflicted', { [CARDS]: { value }, 'cosmere-enhanced-system': { value: ours } }),
    ).toEqual({ [CARDS]: { '-=value': null } });
  });
});

describe('reprise du réglage des postures', () => {
  const take = (active: string[], stored: Record<string, unknown> = {}) => {
    const old = {
      active: (id: string) => active.includes(id),
      stored: (key: string) => stored[key],
    };
    return stanceTakeover(old, takeover(old));
  };

  it('ne fait rien sans le module de cartes, ni quand la règle dit déjà la même chose', () => {
    expect(take([ENCOUNTERS])).toBeNull();
    expect(take([CARDS])).toBeNull();
  });

  it('coupe la prise de posture d’une table qui avait coupé les postures', () => {
    expect(take([CARDS], { [`${CARDS}.stances`]: false })).toBe('never');
  });

  it('la garde quand la règle reste en manuel', () => {
    const off = { [`${CARDS}.conditions`]: false, [`${CARDS}.standUp`]: false };
    expect(take([CARDS], off)).toBe('always');
  });
});

describe('reprise de la lecture du texte', () => {
  it('suit le bouton Afflicted du module de cartes, actif d’origine', () => {
    const reads = (active: string[], stored: Record<string, unknown> = {}) =>
      readsText({ active: (id) => active.includes(id), stored: (key) => stored[key] });
    expect(reads([CARDS])).toBe(true);
    expect(reads([CARDS], { [`${CARDS}.afflictedButton`]: false })).toBe(false);
    expect(reads([])).toBe(false);
  });
});

describe('les actions des modules d’origine', () => {
  it('changent d’identifiant', () => {
    expect(convertedId('cac-stand-up')).toBe('ces-stand-up');
    expect(convertedId('cac-treat-medicine')).toBe('ces-treat-medicine');
    expect(convertedId('brace')).toBeUndefined();
    expect(convertedId(undefined)).toBeUndefined();
  });

  it('les macros qui les citent suivent, par identifiant comme par compendium', () => {
    expect(
      convertCommand(
        "fromUuid('Compendium.cosmere-advanced-cards.actions.Item.cacStandUpAction'); i('cac-treat-medicine')",
      ),
    ).toBe(
      "fromUuid('Compendium.cosmere-enhanced-system.actions.Item.cesStandUpAction'); i('ces-treat-medicine')",
    );
    // L'objet du personnage garde son identifiant de document.
    expect(convertCommand('Actor.a.Item.cacStandUpAction')).toBeNull();
  });
});

describe('module d’origine activé après le premier lancement du socle', () => {
  const only = (module: string, stored: Record<string, unknown> = {}) =>
    settingsTakeover({ active: (id) => id === module, stored: (key) => stored[key] });

  it('n’attend que les modules actifs qui n’ont pas été repris', () => {
    const active = (id: string) => id !== SPHERES;
    expect(pendingOrigins([], active)).toEqual([CARDS, ENCOUNTERS]);
    expect(pendingOrigins([CARDS], active)).toEqual([ENCOUNTERS]);
    expect(pendingOrigins([CARDS, ENCOUNTERS], active)).toEqual([]);
  });

  it('reprend ses règles et ses choix en une fois, sans ceux des autres modules', () => {
    const stored = {
      [`${ENCOUNTERS}.afflictedBossTurns`]: 'both',
      [`${CARDS}.injurySurprised`]: 'combat',
      [`${SPHERES}.restEmpowered`]: 'long',
    };
    expect(only(ENCOUNTERS, stored)).toEqual({
      rules: auto('surprised.turnEnd', 'afflicted.turnEnd', 'empowered.refill'),
      choices: { afflictedBossTurns: 'both' },
      sheetOff: false,
    });
    expect(only(SPHERES, stored)).toEqual({
      rules: auto('empowered.rest'),
      choices: { empoweredRest: 'long' },
      sheetOff: false,
    });
    const cards = only(CARDS, stored);
    expect(cards.rules['action.use']).toBe('auto');
    expect(cards.choices).toEqual({
      injurySurprised: 'combat',
      catalogText: 'on',
      catalogApply: 'announce',
    });
  });

  it('coupe les greffes de la fiche quand le module de cartes avait coupé les siennes', () => {
    const stored = { [`${CARDS}.valuedConditions`]: false, [`${CARDS}.shardbladeInjury`]: false };
    expect(only(CARDS, stored).sheetOff).toBe(true);
    expect(only(ENCOUNTERS, stored).sheetOff).toBe(false);
  });
});

describe('la description de Réinfuser déjà copiée sur un personnage', () => {
  const both = (text: string) => ({ value: text, chat: text, short: text });

  it('ne nomme plus le lien de spren, dans la langue de la copie, retouches gardées', () => {
    expect(
      unveiledDescription(both('<p>Mine. All, within the range of your spren bond.</p>')),
    ).toEqual(both('<p>Mine. All, within 30 feet, further with some talents.</p>'));
    expect(unveiledDescription(both('<p>Tout, à la portée de votre lien de spren.</p>'))).toEqual(
      both('<p>Tout, à 30 pieds au plus, davantage avec certains talents.</p>'),
    );
  });

  it('ne touche à rien d’autre', () => {
    expect(unveiledDescription(both('<p>Récrite par le MJ.</p>'))).toBeNull();
    expect(unveiledDescription({ value: null })).toBeNull();
    expect(unveiledDescription(undefined)).toBeNull();
  });
});
