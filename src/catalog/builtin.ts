// Liste intégrée : ce que font des actions du système et des livres (docs/api.md, § 7). Fichier généré hors du dépôt,
// depuis un relevé relu à la main. Le contenu des livres est sous licence : ni identifiant, ni nom, ni texte ici.
// Clé : empreinte de l'identifiant ; `texts` : débuts d'empreintes de textes. Une première règle vide : l'identifiant
// est partagé avec des actions qui ne font rien de tel. Une distance de 0 à demander : le texte ne dit pas de montant.
import type { Entries } from './catalog';

export const BUILTIN: Entries = {
  '00731e6ff58328db572e606c07206e6f8c66464d415e15df3bdb38b62af13e0d': {
    infuses: {
      surge: 'ill',
      into: ['character'],
      more: {
        ranks: 'ill',
        talent: 'd3dbd6c22c3d2a9a92340135664351061d3ba9ea6f16e705d231669ffb61f0c6',
      },
      token: {},
    },
  },
  '0087c8b2ff240c7c861aa60f83eb81daad086190b9fceecd2272eb061e1592b5': {
    infuses: { surge: 'adh', into: ['item', 'location'] },
  },
  '03c6353008cabf0f89172b0f63d946bae13fe651a2bcc93fdfb4e551b3235924': {
    applies: [
      {
        status: 'surprised',
        target: 'targets',
        on: 'hit',
        duration: { value: null, expiry: 'turnStart' },
        turnOf: 'origin',
      },
    ],
  },
  '0a0fcd584596b10da2b7c2169ad5564e9797b70adbfa70585b124823b2089bb5': [
    {},
    {
      texts: ['c6479f4874c5'],
      applies: [
        {
          status: 'determined',
          target: 'self',
          on: 'use',
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'wil', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
    },
    {
      texts: ['0a73d1b09112'],
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'wil', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: 'd936d5591f6dc52ec592b39caeb710678be6204c98ff0e3c1811b46d34a3d9b1',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
  ],
  '0a4553ad892ba731d2b2915bba30ffb4869025d9f272710f250671f12acc1481': {
    applies: [
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'str', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'spd', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '0c5d1d86df4eddd83f5f93111ef23309acd6946e5ccdf8147743072967cb7726': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'int', amount: 1 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'awa', amount: 1 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'int', amount: 1 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'awa', amount: 1 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['6a0b4056e5d1'],
    },
  ],
  '0cf40cc591bb6cc965fdd6b28deebef66de5627f6b5e0501e63d7b2afbae5874': {
    infusionUpkeep: { surges: ['grv'], into: ['self'], free: 'always' },
  },
  '0d2661c78ab21737a064f234af0614874fa026c112d9a20aa36fcee5e3fccd90': {
    infusionUpkeep: { surges: ['ill'], free: 'ask' },
  },
  '0df9965c9370e39a57ff768ec5018471c556368b26f45896ed4e96081f0c0905': {
    texts: ['ec0f50a7b3f5'],
    movement: { distance: { rate: 1 } },
  },
  '0e9e8482d91e4c1024b9a5db62cffb7ee3c1ab98c718f3b671b16319ff43be9b': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'awa', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: 'b9ff24c27361de0d5d15a1367d095ce87b4de90444c333c7e8be0c4c75c9a36d',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'awa', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['3a5f55f3670d'],
    },
  ],
  '11f702bc63e1c18745e7192538f06f391ddce333b1ded4bfecde069c0b484c69': {
    texts: ['c1093319d12d'],
    movement: { distance: { feet: 10 } },
  },
  '125159af0a70702e145d52fc1631bb61aceceb41c4185a1b2d250d4ff06dbede': {
    texts: ['a52b71761ad6'],
    movement: { distance: { rate: 1 } },
  },
  '169975fff50b42754c1c56b667c4941c4728b05998c2f98b590790856d85dc9c': {
    applies: [
      {
        status: 'slowed',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '17af9047af098a181bf3ea60076ee8ffad837268a52014716cb393262af7adb1': {
    texts: ['9a46d2ca780e'],
    movement: { distance: { feet: 25 } },
  },
  '1865dbd401594db2342951971737b6b4271122d4cb21d1ac3545dbb9b01fbeb0': {
    applies: [
      {
        status: 'afflicted',
        target: 'targets',
        on: 'hit',
        value: { formula: '1d8', damageType: 'keen' },
        duration: { value: 1, units: 'minutes' },
      },
    ],
  },
  '1b0edbb46df4b9a2cc70d798e9c6ab8348bf5baab9caf4d515a689855ec1405d': {
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '0c5d1d86df4eddd83f5f93111ef23309acd6946e5ccdf8147743072967cb7726',
      },
    ],
  },
  '1d110c9ad439c5c6135b6a7258819cb2a70c4634c0777b7c39cf4e890b336bbd': {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '1d5616243c2747b670dde90a5d5e16d166d11599e0945237761ec83e15b8ada0': {
    texts: ['8a2c609eb999'],
    movement: { distance: { rate: 0.25 } },
  },
  '1f62c561a7651ff8dec91e50f05999c7bbb7c2ed9ad9bbb9269a3030e6a86325': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'spd', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: 'aa1e3c333a1578e6c03fc932fd2a4bea18ca61e33d22e924e8c356f2b62d1fed',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'spd', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['a93a903c6454', 'ef8fc68055c9'],
    },
  ],
  '231fc92f1ce5671f3b80f9d43368b564085ab9857a83d8387dd05b31b43474ce': {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
  '248335efd75cc34b3cc97a8de3034030b69e8708d4f3e918eb65e8c3ff19d2bb': {
    infusionUpkeep: { surges: ['adh'], every: { ranks: 'adh' } },
  },
  '29a933f774e6a0b50a897b08104d6ec44616c1a684a1ab6e4ded7df97ae28718': {
    texts: ['9cd69233b41d'],
    movement: { distance: { rate: 1 } },
  },
  '2aa70ee119b1f7f8b91614a96706f99807c5411e84dc1c1e60852a103238df5c': {
    applies: [
      {
        status: 'afflicted',
        target: 'targets',
        on: 'hit',
        value: { formula: '1d4', damageType: 'vital' },
      },
    ],
  },
  '2cd3d994b56e56fce4311a76b7de32b69d8e4ea5c744d8da72033b5ce73e9aa2': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'int', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: '55bdafc0f4d523f76336503c786d076a4ce53723b5aa79f83cec0d873ace92c2',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'int', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['52bd86ac91c2'],
    },
  ],
  '2f27f0f2effac003f3c97dcb9c8bffcd67e53e1f2bb6b05f495f78b354910f49': {
    texts: ['1842e0400db3', '908462195340', 'a00960b4c13d', '4438825cb434'],
    movement: { distance: { rate: 1 }, mode: 'walk' },
  },
  '30ad61bbacc07e2dbce44d602e9127166bacf08824ae3247421ebdcaca028457': {
    cost: { type: 'act', value: 2 },
  },
  '316548fb3fbcd1545087d4386a12eec968e63306ad61564ef10a48b05e374b8a': {
    texts: ['9aae1b213c18'],
    movement: { distance: { rate: 1 } },
  },
  '321d703f7455b98b98c803dcba8e745025b34f629db6c2e8eef47b350d647457': [
    {},
    { texts: ['c27c8730c820'], applies: [{ status: 'prone', target: 'targets', on: 'use' }] },
  ],
  '345df0b0e220e21577dab8c0f6b9dc422fcbadd2612e7d7cae5bfb60e74b6669': {
    applies: [
      {
        status: 'stunned',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '3d34025b93d0dca03f260368811ca89606892242238c648a84077e7844b5a537': {
    infuses: { surge: 'tsn', into: ['item', 'location'] },
  },
  '403c42e33f19b96bacf625c5b31d8ad1695c86484a8e3539af35e55ad9db3101': {
    applies: [{ status: 'determined', target: 'targets', on: 'use' }],
  },
  '416dea7d3b4da90d8a0a0cf80784f1b35e453d12512c8ae9945394e5cf42bfb3': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'str', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: '7b25fe302169ad20ce490c03db2add0ca5635d02fa4ea0b104d0c36e3e2ce587',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'str', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['b25c39f4dfb5'],
    },
  ],
  '4223951636bd2abf92794230198f983055fb177e50da29f0c068207d18412dea': {
    applies: [
      {
        status: 'determined',
        target: 'targets',
        on: 'use',
        duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
      },
    ],
  },
  '439e49ea1ca17569ddccc8434a741341d55a81e5556999bcb99ebf14b33a9dfb': {
    applies: [
      {
        status: 'afflicted',
        target: 'targets',
        on: 'hit',
        value: { formula: '1d8', damageType: 'keen' },
        duration: { value: 2, units: 'rounds' },
      },
    ],
  },
  '43ed95a4b5b9abf470d3fac42d7c81b49774706ca479e5c48b3f18c7cc08c2aa': {
    applies: [
      {
        status: 'focused',
        target: 'self',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '4868e5cf2a086e1c197ce0bbc29720db9e95527e1a64341c6a346ace2eaae8d2': {
    offers: [{ rule: 'life.return' }],
  },
  '497a48d99526cc76a56de9228b6cb400bd7282fb326a76aa419b5564a0a53923': [
    {},
    {
      texts: ['5756d65a9f19'],
      applies: [
        {
          status: 'slowed',
          target: 'targets',
          on: 'hit',
          duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
          turnOf: 'origin',
        },
      ],
    },
  ],
  '4a51e76b5328069aae4be082d3eb6acb56e4f7e8e97fc8eab71ee001fef448eb': {
    infusionReach: { feet: 20 },
  },
  '4ad5910e9dafb92df1358304678516ec2a2b4b10c3c38e248317a40608f1e945': {
    applies: [
      {
        status: 'determined',
        target: 'targets',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'focused',
        target: 'targets',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '4b128d14594933fa41d74554cbe70ba53947d9e984a45e23674de4c303a31b42': {
    texts: ['4380057b4c01', '4b6beecc78b6'],
    movement: { distance: { rate: 0.5 } },
  },
  '4b17b037ae9e9777b2ec1093c6784f7e54019adbc821d678dcb40c5a1f840407': {
    applies: [
      {
        status: 'focused',
        target: 'self',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'focused',
        target: 'targets',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '4b81a53604f271806f6e2e8ad875f53845c2e8bbcd47a932ab8b8283b6e30033': {
    applies: [{ status: 'prone', target: 'targets', on: 'hit' }],
  },
  '4e1f11675e8da9741aee312a9d9d766c419563378d170147a33afaad3ce715a2': {
    infuses: { surge: 'chs', into: ['item', 'location'] },
  },
  '4eed6976b77d23163e16360fe2705d6e3d389574d9af9bddc1e982df4a2485df': {
    infuses: { surge: 'prg', into: ['character'] },
    applies: [
      {
        name: 'Infusion',
        target: 'targets',
        on: 'infuse',
        changes: { healing: [{ formula: '1@scalar.power.prg.die + @skills.prg.mod' }] },
      },
    ],
  },
  '4f47e2827085bd2d0461bcfc444c3fab0cc671f0aedb0daac37336455aa99731': {
    cost: { type: 'rea', value: 1 },
  },
  '4fbfc0e54f984b8426c8f504000d8344e5cc068b08af210a69e2bb984b475cb5': {
    infusionUpkeep: { surges: ['abr'], into: ['self'], free: 'always' },
  },
  '55bdafc0f4d523f76336503c786d076a4ce53723b5aa79f83cec0d873ace92c2': {
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'int', amount: 1 } },
    ],
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '2cd3d994b56e56fce4311a76b7de32b69d8e4ea5c744d8da72033b5ce73e9aa2',
      },
    ],
  },
  '567543aa6739764b2cccc7838c67c864f659ab80198795c6d93e09d1b7025161': {
    applies: [
      {
        status: 'determined',
        target: 'targets',
        on: 'use',
        duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
      },
    ],
  },
  '5ad8b04847202dbe298ad789b67922790dfb59d642e742566ade89ef5d891008': {
    applies: [{ status: 'exhausted', target: 'targets', on: 'hit' }],
  },
  '5bc08c9fad93d0732692779e1d219e50d522295faa56bafc775bd6e4c477c650': {
    infuses: { surge: 'abr', into: ['self', 'item', 'location'], zone: {} },
    applies: [
      { status: 'prone', target: 'targets', on: 'enter', test: { skill: 'agi', versus: 'abr' } },
    ],
  },
  '5d1337685a229838f0cff566248134a9709f89eb81c8cda98568d285933df19d': {
    texts: ['884e7a9ba0e3', '2fec7bfca9dc'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  '5df869b3f81bb2f1e62a92d6917b191ae40e51d105364720f7040f2d32253e83': {
    applies: [
      {
        status: 'immobilized',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'rounds' },
      },
    ],
    cost: { type: 'act', value: 2 },
  },
  '63d88b3f35fda11a60273b2cffebd8b791eee95a5241df2d7d5207c745981308': {
    allowedWhile: ['unconscious'],
  },
  '656c9f7e25b46835ee218398892b7e00a9a3b0600d5672791a17002d6ed084fc': { recovers: true },
  '6663856b251706a20eb3429a0dea3216d2c556a1831e8a33ab5cd835ed3ffa13': {
    texts: ['fc268cc96335'],
    movement: { distance: { rate: 1 } },
  },
  '66e092e0561efb92144602f50c52e660480da14faa9a781e84dbefd70d6922b9': {
    removes: [{ status: 'focused', from: 'self' }],
    applies: [
      { status: 'exhausted', target: 'self', on: 'use' },
      { status: 'exhausted', target: 'self', on: 'use' },
    ],
  },
  '677beb58f8c052a05acdcfb4b7b62c8ce231351625a0b3452a18aac6fc3ee0fd': {
    applies: [{ status: 'prone', target: 'targets', on: 'hit' }],
  },
  '6796087b64d2bbe6c1da43ac6d12c1e83dfffbcca528e6052a067381250fd9e8': {
    texts: ['a4a707523ac7'],
    movement: { distance: { rate: 1 }, ask: true },
  },
  '67d5f944209201cb858e18ca73bf37ca3d11e33ca0fa156abc0d84de2d0ae7bd': {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '6a400f89873c89294957da73f5fd73fb9257bc726aa318ccd919a358349deb63': {
    applies: [{ status: 'stunned', target: 'targets', on: 'use' }],
  },
  '6a7c7e0a8d6c9f548b4b7cd790bea997504fd5466b09f93ea06d45e4ac73c58c': {
    texts: ['78ed6fd49862'],
    movement: { distance: { feet: 40 }, ask: true },
  },
  '6bf3850927b564cdd19f75012a70c318c9d87e3a42fdde013400a06cfe8bf4ef': {
    texts: ['f4383f169f2b', '45fdd19eac82', '712e41887531'],
    movement: { distance: { feet: 5 } },
  },
  '6dee7e291120fd536dfa20851c92c6a10ce1bdb24960f20645120b4c6c0c7217': {
    infuses: {
      surge: 'ill',
      into: ['character'],
      more: {
        ranks: 'ill',
        talent: 'd3dbd6c22c3d2a9a92340135664351061d3ba9ea6f16e705d231669ffb61f0c6',
      },
      token: { solid: 'trs' },
    },
  },
  '70b47cfafb0f7676fbaabbedde9b1fe5030c17ec117760dc6823d055b0acbd64': {
    infuses: { surge: 'tsn', into: ['character'], token: { solid: 'tsn' } },
  },
  '713e640d21280d6cae939555c307d198d8108e3852666ec285b25dcb8529c16c': {
    applies: [
      {
        status: 'restrained',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '71747126c0261a2ea4494794882f966e220c97ce32d220ecde418a326a54a4e8': {
    texts: ['41a0033f695b', 'c8c463fdb1d8', '717922a5058a'],
    movement: { distance: { rate: 1 } },
  },
  '71d33197900936edbdef09a297b6de983f16dc8bb4caab5cd29ca81277fc26aa': {
    texts: ['6102108c7f41'],
    movement: { distance: { rate: 1 } },
  },
  '74ed91c9796fc1408a86f716871f3e863b3cbf1e8441e1e85378669b209f6611': {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '798e3a13c2463ceef39b4461f39b4c90f2f17f740f9c7cc772a695a6e1fb7a39': {
    infusionUpkeep: { surges: ['tsn'], every: { ranks: 'tsn' }, free: 'held' },
  },
  '7b25fe302169ad20ce490c03db2add0ca5635d02fa4ea0b104d0c36e3e2ce587': {
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'str', amount: 1 } },
    ],
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '416dea7d3b4da90d8a0a0cf80784f1b35e453d12512c8ae9945394e5cf42bfb3',
      },
    ],
  },
  '830e3c6bdd1e5b6184dd2b64098b0216065a32aeb53945a2b83e534141452e98': {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  '87bd9e68e9bbaab5bbab56ada5af73d835f2c8600934f7c2aa691e68833a3224': {
    texts: ['ec30cf9084cb', 'b0062cff6954'],
    movement: { distance: { rate: 0.5 } },
  },
  '8c5d0342b2bd8c07eabf54c7a904a8586d6cf676a70592f92a27b8b4d46933a1': [
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'pre', amount: 2 },
          duration: { value: { ranks: 'fer' }, units: 'rounds' },
        },
      ],
      removes: [
        {
          status: 'diminished',
          from: 'self',
          by: 'a93aba94720f27a15062209709e6e046cbdca85f7378fc241386ef295b793792',
        },
      ],
      maintain: { cost: { type: 'fre' } },
    },
    {
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'pre', amount: 2 },
          duration: { value: null, expiry: 'cosmere-enhanced-system.sceneEnd' },
        },
      ],
      texts: ['c68112d10f6a'],
    },
  ],
  '8d20bc921ea6326ae011c7b276994744b3a6a0b8484006865e170f800348e152': {
    infusionReach: { feet: 20 },
  },
  '8d4f40fe54daad69c1d11c4d8e8528747b1df626722c44f6f307218df05b4a1a': {
    texts: ['278847e272d9', '73ad10100174'],
    movement: { distance: { feet: 10 } },
  },
  '8e0fc6bb1870adf5f531afa734ba0cdf3e60422acf5be9574837527efe1ea16a': {
    applies: [{ status: 'determined', target: 'targets', on: 'use' }],
  },
  '906b9c0c44f06558768fa62c572f9c959658df5a5497e2d76bfd436493f0f44e': {
    texts: [
      '7604a220a190',
      '2c584ce4dd07',
      '43f784b64b8b',
      'ffbefe9446a6',
      'b136c2dba425',
      '65bd1fcfdd53',
    ],
    movement: { distance: { rate: 0.5 } },
  },
  '919403e547f950f07edf871bc0b07ec65c5538589a2336dfa4d50584dd0ccdf8': {
    texts: ['4e1110bdc08a', '9705b3300a7a'],
    movement: { distance: { rate: 1 }, mode: 'fly', ask: true },
  },
  '9226693835f6fb378f9e609bdb2949066afd4ef1914fc08e2b45d9264c6290e0': {
    texts: ['acc0e0575309'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  '933b389211320340f86dfc57e721c6bd1392c09de92f69804a8c7d1500058fd1': {
    texts: ['816cc0dbc07b', 'd548bb08b692', '711668b433d3'],
    movement: { distance: { feet: 60 }, mode: 'fly' },
  },
  '965ecac6f7b1aca4e0722b7d6f79b7b6a34237612098ac7f742cab4e21b2f71f': [
    {},
    { texts: ['1e83d69bf52d'], applies: [{ status: 'restrained', target: 'targets', on: 'hit' }] },
  ],
  '966c0e8a56a346ffe9748bee55014cf20af36a0a33479761928ed6a4900f328c': {
    allowedWhile: ['unconscious'],
  },
  '98dcdd1760c87fb3dfda4440ad62d3f8c829c12f935fcb4956efe9971782f647': {
    applies: [{ status: 'restrained', target: 'targets', on: 'hit' }],
  },
  '9a991095a5b08768a7040ffa00827cdc87001afe507dfcf7e8ffcb8ffd091d59': {
    infuses: { surge: 'ill', into: ['self'], upkeep: { free: 'always' } },
  },
  '9ad9e902222059e831ca9c03cd168d2ea53629098724e6e3d0907b8126b199f3': {
    cost: { type: 'act', value: 2 },
  },
  '9b223e612efa7b685a0abe4b3a4a1c8bccb6fad0e85e27d364428b5ed32b251f': {
    infusionReach: { bond: 100 },
  },
  '9b2380476533c0b39016d0060ff06f4729db61574bb4886fea6ff7e78cfa9adf': {
    applies: [{ status: 'focused', target: 'targets', on: 'use' }],
  },
  '9ca811dc2aff0f0b9fe79fadef592e531dbcdbd61ed4c82f2137684ccbfb5185': {
    applies: [{ status: 'exhausted', target: 'targets', on: 'hit' }],
  },
  '9cf660df133d901ff09a50455ed84656f816291a530b70c53dcd3fa9e7a82c76': {
    applies: [
      {
        status: 'restrained',
        target: 'targets',
        on: 'hit',
        duration: { value: null, expiry: 'turnStart' },
        turnOf: 'origin',
      },
    ],
  },
  a0a7494f0594f07dced2b7c688fa422bbaba25fd2cdbe6c1bfd34e3b9b8de5cd: {
    texts: ['f99aa5bd795e', '2e87426fb773'],
    movement: { distance: { rate: 1 } },
  },
  a2012dfd970f21400f013bce8c6c6a3ef042abd4006c54f8d58f1af43702c08d: {
    applies: [{ status: 'prone', target: 'targets', on: 'hit' }],
  },
  a513aed084b6e01574c5a520911a7b52e9559eec72d5f33b8a4dbe8f3f946633: {
    texts: ['3294a9dc2e69'],
    movement: { distance: { feet: 10 } },
  },
  a52822dac211536fe96dbe7328b43d3a99c4c175d18ff3b463bd956906824df2: [
    {
      texts: ['63abfd2b08a9', '8d9a3032b974', '113db1db2236'],
      movement: { distance: { rate: 1 } },
    },
    { texts: ['4aa0274304ce', '09f0f03a5e20'], movement: { distance: { feet: 40 } } },
  ],
  a6b661a266d63d6a28f2cc250b6b343ee485f6850adc93229829749ac2b67b4e: [
    { infuses: { surge: 'grv', into: ['item', 'location'] } },
    { texts: ['bb10c963a9e0'] },
  ],
  a77363523e968d70e034956498ae4d57de54355ba12e0dc9342277680185bd33: {
    cost: { type: 'rea', value: 1 },
  },
  a7f445b678269cc4938f210a2a6af11e57da557799b941fe7ab6b9d87cf9dd39: {
    infusionUpkeep: { surges: ['prg'], every: { ranks: 'prg' }, into: ['character'] },
  },
  a93aba94720f27a15062209709e6e046cbdca85f7378fc241386ef295b793792: {
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'pre', amount: 1 } },
    ],
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '8c5d0342b2bd8c07eabf54c7a904a8586d6cf676a70592f92a27b8b4d46933a1',
      },
    ],
  },
  aa1e3c333a1578e6c03fc932fd2a4bea18ca61e33d22e924e8c356f2b62d1fed: {
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'spd', amount: 1 } },
    ],
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '1f62c561a7651ff8dec91e50f05999c7bbb7c2ed9ad9bbb9269a3030e6a86325',
      },
    ],
  },
  ab1a1c56dbe45b364e84f6b68536169482fedb0763d6e496418a6524658d0ed2: {
    applies: [
      {
        status: 'diminished',
        target: 'targets',
        on: 'use',
        value: { attribute: 'spd', amount: 2 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
  ad2d84c5141af504417eb49df863ef256214342d05c53c916ec7c015f301cec0: {
    texts: ['4272d293b4d2', '6fcb9196ff9f', '365ae138d4d3', 'd92b001b8e6e'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  adc2fb8c022d7caaebf58eaccd6c61f6a2b5cd7df3d46224e723d5b75b200fc7: {
    infuses: { surge: 'tsn', into: ['self', 'character'] },
    cost: { type: 'act', value: 1 },
  },
  af5538b542aa53b12c3f501e847eabd23fe47a797f9e111a9d55800127815d40: {
    texts: ['d2e24b4ee869'],
    movement: { distance: { rate: 1 }, ask: true },
  },
  af6d0e0d0be80e5aa19169377c46de54ac0d19a698450ad870b7f347b896ad9a: [
    {},
    { texts: ['b2e8b98debe8'], movement: { distance: { rate: 1 }, ask: true } },
    {
      texts: ['e53f2eab390d'],
      infuses: { surge: 'tsn', into: ['self', 'character'] },
      cost: { type: 'act', value: 1 },
    },
  ],
  b163f431840f7b2c0da0fcd4b15322879b417709b7a9a3b8cfcd93b269b78259: {
    applies: [{ status: 'prone', target: 'targets', on: 'hit' }],
  },
  b36f8b19c72095f87b3ec70b6437937c3a3d0beee10ccc4cab51069875d1e383: {
    applies: [
      {
        status: 'afflicted',
        target: 'targets',
        on: 'hit',
        value: { formula: '3+@skills.sur.rank', damageType: 'vital' },
        duration: { value: 1, units: 'rounds' },
      },
    ],
    cost: { type: 'act', value: 2 },
  },
  b64c7ced6771b2c030c9c6a2cc5366dcc72ab173d84cf6e3d03d25bb821fd288: {
    texts: ['d98d9c0c1f64'],
    movement: { distance: { feet: 50 } },
  },
  b69143110e01eb3ba59670383a249edd9737a87637172d8e00283ab5467d5e52: [
    {},
    { texts: ['e95eb9d29b70'], movement: { distance: { feet: 10 } } },
  ],
  b9ff24c27361de0d5d15a1367d095ce87b4de90444c333c7e8be0c4c75c9a36d: {
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'awa', amount: 1 } },
    ],
    removes: [
      {
        status: 'enhanced',
        from: 'self',
        by: '0e9e8482d91e4c1024b9a5db62cffb7ee3c1ab98c718f3b671b16319ff43be9b',
      },
    ],
  },
  bc81d7b34bb70268c2eb1aef3bd76a037f6432d07cad15e287fed811b9428fbf: {
    applies: [
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'str', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'spd', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'int', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'wil', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'awa', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'pre', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  bebf46253bc99adfc8ea0c1ca81ca37f66cbecd82ae9fa520437155cabce2513: {
    texts: ['b279780e9fc9'],
    movement: { distance: { rate: 0.5 } },
  },
  c0441f27f26137d79dec5f063f034001786b31a0712efdc89b22b1b625b611f1: {
    applies: [{ status: 'prone', target: 'targets', on: 'use' }],
  },
  c069824983b6b542f34596c257b921a133e988097c17d5b672bbb35feace1720: {
    applies: [{ status: 'prone', target: 'targets', on: 'use' }],
  },
  c101dd127ffb8379beb450314a28f355dcc4be15c9a44c48bc1de77204eca510: {
    texts: ['f9f126eb9c38', 'df263329cb25'],
    movement: { distance: { feet: 10 } },
  },
  c313420c7524080be59831a076b333ce20f4188b5cc786715bca47c252f5df7e: {
    infusionUpkeep: { surges: ['ill'], every: { ranks: 'ill' }, into: ['item'] },
  },
  c3ae1806434914361dd6231eb1453f4955f324e772d0a88eae9eb4b31efc4a85: {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  c649d232eaa713323d62d5992f7c15af3c0ec311a8fccc342df4801107df8bfb: [
    {},
    { texts: ['ba35b7826923'], movement: { distance: { rate: 1 }, ask: true } },
  ],
  c6dec29c18af835de99f2db04c4df43dd337eb4a4d450a155688a082b06a4e5d: {
    texts: ['1f8d64e7e1f5'],
    movement: { distance: { rate: 1 } },
  },
  c7c048cbb02c369e62601dc161e81410f5d0860a9ff7fa3f700f60da0a2854b7: {
    texts: ['579040b89fb9'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  c9cd54f9e7a81621913319c0d5a08376818c2204986c4a4c444774981926646b: {
    applies: [{ status: 'exhausted', target: 'self', on: 'use' }],
  },
  cb0aee3bb1b5b2fe5c9b8818f6911563090ab684a692b27c0d2a186b9d31f335: [
    {},
    {
      texts: ['ef72b3c0ac32'],
      applies: [
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'str', amount: 2 },
          duration: { value: null, expiry: 'turnStart' },
        },
        {
          status: 'enhanced',
          target: 'self',
          on: 'use',
          value: { attribute: 'spd', amount: 2 },
          duration: { value: null, expiry: 'turnStart' },
        },
      ],
    },
  ],
  cdfec826b5a985ca1b1d20126697575fa073fab3d13452bf0017e82ec570c528: {
    offers: [
      {
        rule: 'life.return',
        talent: '4868e5cf2a086e1c197ce0bbc29720db9e95527e1a64341c6a346ace2eaae8d2',
      },
    ],
  },
  ce845803ab16a7e6dd68f07dd35fc493af5c699c53df75f10b87c18dbf7f5199: { infusionReach: { feet: 20 } },
  cf1e36b44feb6d72793341d0c98d014084028a3d3a6340e2d8aa67e757bab192: {
    applies: [
      { status: 'restrained', target: 'targets', on: 'hit' },
      { status: 'prone', target: 'targets', on: 'hit' },
    ],
  },
  d031226521a5edcb6d0c58820ebcb560653d04c9f2f3457e9515a899af4f7db6: {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
  d14d77d33a2fc672d8f6a53d76daf0c1a9fc63b90ce2bcab41a9d3c9c6fb06fc: {
    cost: { type: 'act', value: 2 },
  },
  d1801b1f5e6be8ee432d5aeef92fec1912e9445f33f34ac9adc4dce39ee3527c: [
    { texts: ['6ca54e825a32'], movement: { distance: { rate: 0.5 } } },
    { texts: ['026cef956a35'], movement: { distance: { feet: 15 } } },
    { texts: ['41846251879a'], movement: { distance: { rate: 1 } } },
  ],
  d313a7879f83731bae5f2456cb35ea48c256b0c200c1c0a57442934e608b84af: {
    texts: ['ab29d912f99d', '2b57f9c10d51'],
    movement: { distance: { feet: 10 } },
  },
  d3c35471e83f7b2aa32077c9eedde6a51cc653f3610e6dd360619d95f08f752e: {
    applies: [
      {
        status: 'surprised',
        target: 'targets',
        on: 'graze',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
  d8d2ababf1d2af17f6a20e4a793bb4df6e6e9d539df85f15c8aec36effac199e: {
    texts: ['c4d4454685df'],
    movement: { distance: { feet: 60 } },
  },
  d936d5591f6dc52ec592b39caeb710678be6204c98ff0e3c1811b46d34a3d9b1: {
    removes: [
      { status: 'determined', from: 'self' },
      {
        status: 'enhanced',
        from: 'self',
        by: '0a0fcd584596b10da2b7c2169ad5564e9797b70adbfa70585b124823b2089bb5',
      },
    ],
    applies: [
      { status: 'diminished', target: 'self', on: 'use', value: { attribute: 'wil', amount: 1 } },
    ],
  },
  d9c3568e2d013655f4f6a0fb93d3ec3262991ff063fc065edca11288a10877b5: {
    texts: ['4b518b0bd398'],
    movement: { distance: { feet: 15 } },
  },
  daebabe04f8a6f704bb918a7c653bb6ac34ff8eb6f97db68ca41c85cfc676008: {
    texts: ['92cc4ac223c1'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  dbe43fd5429aa6a2194c61d2729f3c1fd0612bf7ae0cd7de090f75e96174ecc8: {
    applies: [
      {
        status: 'focused',
        target: 'targets',
        on: 'use',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
  de5268e4cde24b2b3392781c31d532c481ecb1ba26443273eb4add75df8a13be: {
    texts: ['49ee2ee7b240', '316df0e49f65'],
    movement: { distance: { feet: 5 } },
  },
  e10ae26a6df5580d3d8f7808b9603f3e453270b1db9b7d4109ca27e596c45a7e: {
    texts: ['b82f163b79e0', 'a1827a9ee360'],
    movement: { distance: { rate: 0.5 } },
  },
  e35f7aa1fabbe3e555f038a4bbd654d5dee8be02e21ff37e830c86ca38d6f475: {
    applies: [
      {
        status: 'disoriented',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  e415398263ae7ed65ecf5309056d983372b7b4e218cd5d53ead8a3eb009a0310: {
    texts: ['3587655ce6b7'],
    movement: { distance: { rate: 1 } },
  },
  e7ef5e0d0fe3d42ffd7be0427e32267716c5681cfea848b5247f8256bbfeef5c: {
    applies: [{ status: 'stunned', target: 'targets', on: 'use' }],
  },
  e805c04120092146c7c0abb8ae78717835d70392c30dfbd346c4fa6be89cfc2e: {
    texts: ['c9af3a5dcc8e'],
    movement: { distance: { rate: 1 } },
  },
  eb20d6c71d32cc9eb44fbb7abe198d687af01d9fb7d490c72bf9f55d1806786f: {
    applies: [
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'str', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
      {
        status: 'enhanced',
        target: 'self',
        on: 'use',
        value: { attribute: 'spd', amount: 1 },
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      },
    ],
  },
  efae9348547ab9f4a17b06e88255ed309b51207d688089d38d52ff409d0754c5: {
    applies: [
      {
        status: 'afflicted',
        target: 'targets',
        on: 'hit',
        value: { formula: '1d8', damageType: 'vital' },
      },
    ],
  },
  eff49bac00bbc6b1dd3961bbc858ddc6ad4794ad4f724116f007878ad3cd8dff: [
    {},
    {
      texts: ['7f80910a92e8'],
      applies: [
        {
          status: 'afflicted',
          target: 'targets',
          on: 'hit',
          value: { formula: '1d8', damageType: 'keen' },
        },
      ],
    },
  ],
  f0209ebd3e2af439aa729027dfcfcd7678ed815651ac6c2f481316e7400e7510: [
    {},
    { texts: ['4ff410ed39c4', '9a61ad822349'], movement: { distance: { feet: 10 }, ask: true } },
    { texts: ['a20981be57f7'], applies: [{ status: 'restrained', target: 'targets', on: 'hit' }] },
  ],
  f2474d44ff453eeade8bbe5adbf3bc50e25f1af15c35f29879b0df4d5891aba2: {
    applies: [{ status: 'prone', target: 'self', on: 'use' }],
  },
  f3c0bab8554d08657d574ebe5a3726e70b6d61d441f55b1990556ee75158d1a8: [
    {},
    { texts: ['dc9a4caed79d'], applies: [{ status: 'restrained', target: 'targets', on: 'hit' }] },
  ],
  f62e4bd8b88b00d7792b0205bb055f9d9a483b529d20e02a33cbd89d6e541c02: {
    texts: ['c07a363c9048', 'f1f9172616c7', 'b6dfee313350', '231bdc7454c5'],
    movement: { distance: { feet: 0 }, ask: true },
  },
  f854b5bc30776ff163d8c74e932da3b6d55b35007652a3d4b123dcfee9397ab5: {
    applies: [{ status: 'braced', target: 'self', on: 'use' }],
  },
  fc3db27a44e3bbbe9a4e8e82be5d4de0be892fce1a44ed923c025cfeb032575f: [
    {},
    {
      texts: ['d32554ac30fd'],
      applies: [
        {
          status: 'slowed',
          target: 'targets',
          on: 'hit',
          duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
          turnOf: 'origin',
        },
      ],
    },
  ],
  fc626e3e0ebd9db32abfefb91cbf2498f411db96b8f73c69ba7fd3236f0d23ab: {
    applies: [{ status: 'immobilized', target: 'targets', on: 'hit' }],
  },
};
