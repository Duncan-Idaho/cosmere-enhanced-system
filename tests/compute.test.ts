import { describe, expect, it } from 'vitest';
import type { StatusId } from '../src/api/types';
import { fingerprint } from '../src/catalog/fingerprint';
import { type AppliedEffect, computeActorData, computeUsable } from '../src/data/compute';
import { STANCES } from '../src/stances/definitions';
import { DEFINITIONS } from '../src/states/definitions';

const speeds = { walk: 25, swim: 0, fly: 30 };
const t = (key: string, data: Record<string, string> = {}) =>
  key === 'CES.Source.Explained'
    ? `${data.source} : ${data.text}`
    : [key, ...Object.values(data)].join(' ');

const state = (status: StatusId, over: Partial<AppliedEffect> = {}): AppliedEffect => ({
  uuid: `effect-${status}`,
  name: status,
  item: null,
  statuses: [status],
  level: 1,
  defined: true,
  own: DEFINITIONS[status].changes,
  ...over,
});
const compute = (...effects: AppliedEffect[]) => computeActorData(effects, speeds, t);

describe('donnée calculée', () => {
  it('n’a pas de crochets dans ses libellés, qui servent de légende à un terme de jet', () => {
    const { rolls, speed } = compute(
      state('exhausted', { name: 'Exhausted [-2]', level: 2 }),
      state('restrained', { name: 'Restrained', item: 'Filet [lourd]' }),
    );
    expect(rolls[0]).toMatchObject({
      label: 'Exhausted (-2)',
      source: { label: 'Exhausted (-2)' },
    });
    for (const { label } of [...rolls, ...speed.walk.modifiers]) expect(label).not.toMatch(/[[\]]/);
  });

  it('est neutre sans effet', () => {
    const speed = (system: number) => ({
      value: system,
      system,
      movement: 'normal',
      modifiers: [],
    });
    expect(compute()).toEqual({
      rolls: [],
      grants: [],
      costs: [],
      speed: { walk: speed(25), swim: speed(0), fly: speed(30) },
      actions: { actionsLost: 0, reactionsLost: 0, fastTurn: true, only: null, modifiers: [] },
    });
  });

  it('divise la vitesse une seule fois, au pied supérieur, et la dit nulle quand il le faut', () => {
    const halved = compute(state('slowed'), state('prone')).speed;
    expect([halved.walk.value, halved.fly.value, halved.walk.modifiers.length]).toEqual([
      13, 15, 2,
    ]);
    expect(compute(state('slowed'), state('restrained')).speed.walk).toMatchObject({
      value: 0,
      system: 25,
      movement: 'fixedOnly',
    });
    expect(compute(state('restrained'), state('immobilized')).speed.walk.movement).toBe('none');
  });

  it('ne cumule pas les actions perdues', () => {
    const { actions } = compute(state('stunned'), state('surprised'), state('disoriented'));
    expect(actions).toMatchObject({ actionsLost: 2, reactionsLost: 1, fastTurn: false });
    expect(actions.modifiers).toHaveLength(3);
  });

  it('multiplie par le niveau, et additionne les niveaux de chaque source', () => {
    const { rolls } = compute(
      state('exhausted', { level: 2 }),
      state('exhausted', { uuid: 'autre', name: 'Fatigue', item: 'Blessure' }),
    );
    expect(rolls.map(({ id, value, label }) => [id, value, label])).toEqual([
      ['state:exhausted', 2, 'exhausted'],
      ['state:exhausted:1', 1, 'CES.Source.Item Fatigue Blessure'],
    ]);
    expect(rolls[0]).not.toHaveProperty('perLevel');
  });

  it('ne donne qu’un avantage pour un état présent deux fois', () => {
    const { grants } = compute(state('prone'), state('prone', { uuid: 'autre', item: 'Objet' }));
    expect(grants).toEqual([
      {
        id: 'state:prone',
        kind: 'advantage',
        attack: 'melee',
        reach: true,
        source: { uuid: 'effect-prone', label: 'prone', status: 'prone' },
        label: 'prone',
      },
    ]);
  });

  it('prend la définition courante pour un effet sans numéro, et y ajoute ce qu’il dit de plus', () => {
    const written = state('prone', {
      defined: false,
      own: {
        // La même chose que la définition, écrite à la main : une seule fois.
        grants: [{ reach: true, kind: 'advantage', attack: 'melee' }],
        rolls: [{ kind: 'bonus', value: 1 }],
      },
    });
    const data = compute(written);
    expect(data.grants).toHaveLength(1);
    expect(data.speed.walk.value).toBe(13);
    expect(data.rolls).toMatchObject([{ id: 'effect:effect-prone:0', kind: 'bonus', value: 1 }]);
  });

  it('laisse foi à l’effet modifié qui porte le numéro', () => {
    const data = compute(state('prone', { own: { speed: [] } }));
    expect([data.grants, data.speed.walk.value]).toEqual([[], 25]);
  });

  it('lit un effet sans état', () => {
    const data = compute(
      state('prone', {
        uuid: 'don',
        name: 'Don',
        statuses: [],
        own: { costs: [{ resource: 'foc', delta: -1 }] },
      }),
    );
    expect(data.costs).toEqual([
      {
        id: 'effect:don:0',
        resource: 'foc',
        delta: -1,
        source: { uuid: 'don', label: 'Don' },
        label: 'Don',
      },
    ]);
  });
});

describe('actions permises', () => {
  const refused = { allowed: false, by: { source: { status: 'unconscious' } } };

  it('ne reste à un Unconscious que celles qui se disent permises', () => {
    const effects = [state('unconscious')];
    for (const action of ['autre', null]) {
      expect(computeUsable(effects, action, ['unconscious'], t)).toEqual({
        allowed: true,
        by: null,
      });
      expect(computeUsable(effects, action, [], t)).toMatchObject(refused);
      expect(computeUsable(effects, action, ['stunned'], t)).toMatchObject(refused);
    }
    expect(computeUsable([state('prone')], null, [], t).allowed).toBe(true);
  });

  it('lit encore la liste d’un effet posé avant', () => {
    const old: AppliedEffect = {
      ...state('unconscious'),
      defined: true,
      own: { actions: [{ fastTurn: false, only: ['permise'] }] },
    };
    expect(computeUsable([old], 'permise', [], t).allowed).toBe(true);
    expect(computeUsable([old], 'autre', ['unconscious'], t).allowed).toBe(true);
    expect(computeUsable([old], 'autre', [], t)).toMatchObject(refused);
  });
});

describe('posture', () => {
  it('publie ce qu’elle change sous `stance:<id>`, avec sa source', () => {
    const own = STANCES[fingerprint('flamestance')]!;
    const stance: AppliedEffect = {
      uuid: 'talent',
      name: 'Posture',
      item: null,
      statuses: [],
      level: 1,
      defined: true,
      own,
      key: 'stance:flamestance',
    };
    expect(compute(stance).rolls).toEqual([
      {
        kind: 'advantage',
        skills: ['inm'],
        id: 'stance:flamestance',
        source: { uuid: 'talent', label: 'Posture' },
        label: 'Posture',
      },
    ]);
  });

  it('a une entrée par posture qui change un jet ou un coût', () => {
    // Celles que le système a dans ses packs ; les autres ne se nomment pas ici.
    for (const id of ['vigilant-stance', 'ironstance']) {
      expect(STANCES[fingerprint(id)], id).toBeDefined();
    }
    expect(Object.keys(STANCES)).toHaveLength(5);
  });
});
