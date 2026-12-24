# API et format des données : proposition

**Statut : proposition soumise à l'humain (issue #3). Rien n'est implémenté, rien n'est fusionné comme API avant sa
réponse.** Les types sont dans `src/api/types.ts` ; les exemples de ce document sont compilés par
`tests/api-examples.test.ts`.

Versions essayées : Foundry 13.351 avec `cosmere-rpg` 3.1.2, Foundry 14.371 avec le système porté que sert le banc
(3.2.0.1), fork d'Advanced Encounters 1.3.1.20.

## 1. Ce que les essais ont montré

Essais joués par le banc, en MJ et en joueur, dans les deux générations (`tests/e2e/dependencies.spec.ts`).

### Un changement d'effet qui vise un drapeau

Identique en Foundry 13 et 14, sur le personnage comme depuis un effet porté par un objet (talent, équipement, armure) :

| Changement sur `flags.cosmere-enhanced-system.…` | Résultat en mémoire |
| --- | --- |
| Ajouter `2`, puis ajouter `3` | `5` |
| Remplacer par `advantage` | `"advantage"` |
| Remplacer par du JSON | l'objet lu |
| Ajouter `["a"]`, puis `["b"]` | `["a", "b"]` |
| Personnalisé | rien d'écrit ; le hook `applyActiveEffect` est appelé |
| Au plus haut, sur un drapeau absent | rien d'écrit |

- Rien n'est jamais enregistré : `actor._source.flags` reste vide. Le joueur lit la même valeur que le MJ.
- En V14, le changement est rangé autrement (`{ key, value, type: 'add', phase: 'initial' }`, valeur typée) ; un effet
  créé à l'ancienne forme (`mode: 2`) est converti à la création.

Conséquence : un effet d'objet peut contribuer à une donnée du socle par un changement d'effet, sans code.

### Le champ du système qui peut porter chaque règle

| Règle | Champ du système | Essai | Proposé |
| --- | --- | --- | --- |
| Vitesse −5 après s'être relevé | `system.movement.walk.rate.bonus` | 25 → 20, affiché par la fiche | effet sur le bonus (question 1) |
| Vitesse divisée par deux (Slowed, Prone) | aucun | multiplier `derived` est écrasé par le système ; `value` n'a pas de mutateur | réponse de l'API |
| Vitesse nulle (Restrained, Immobilized, Unconscious) | `override` + `useOverride` | force bien 0, mais un bonus s'y ajoute (0 + 10 = 10) | réponse de l'API |
| Enhanced, Diminished | `system.attributes.<a>.bonus` | déjà fait par les modules d'origine | changement de l'effet |
| Niveau d'Exhausted | `system.stacks` de l'effet | champ du système | champ du système |
| Immunité à un état | `system.immunities.condition.<id>` | lu par `toggleStatusEffect` seulement | lu aussi par `states.apply` |
| Posture en cours | mode `stance` de l'acteur | champ du système | lu, jamais copié |
| Montant d'Afflicted, pouvoir de Depleted | aucun | | drapeau de l'effet |
| Actions perdues, tour rapide interdit, action interdite | aucun | | réponse de l'API |
| Jets et coûts | aucun | | donnée calculée (§ 4) |

Corriger la valeur dérivée en mémoire est écarté : la fiche afficherait une vitesse que le système n'a pas calculée, ce
qui change le jeu en V13, et Restrained (vitesse nulle, distance fixe permise) ne s'y dit pas.

### L'ordre réel des événements de tour

Mêmes séquences en Foundry 13 et 14.

**Système seul.** Foundry n'a pas de tour courant : `combat.turn` reste à 0.

- Début de rencontre, chez qui clique : `combatStart`, puis `cosmere-rpg.combatRoundStart` (avec l'ancien round, 0),
  puis chez tous : remise à zéro des combattants, `updateCombat`, `combatTurnChange`.
- Prendre son tour : un seul `updateCombatant` (`flags.cosmere-rpg.activated: true`), chez tous. **Aucun événement de fin
  de tour.**
- Round suivant, chez qui clique : `cosmere-rpg.combatRoundEnd`, `combatRound`, puis chez tous la remise à zéro,
  `updateCombat`, et chez qui clique `cosmere-rpg.combatRoundStart`.
- Boss : une seule ligne de données pour ses deux tours. Le clic sur son tour rapide écrit `activated`, comme pour le
  tour lent : les deux tours ne se distinguent pas (défaut du système 3.1.2).

**Avec Advanced Encounters.** `combat.turn` vaut `null` entre deux tours et `combatTurnChange` (chez tous) dit chaque
changement, avec le combattant d'avant et celui d'après :

| Geste | `combatTurnChange` |
| --- | --- |
| Début de rencontre | personne → personne, round 0 → 1 |
| Prendre son tour | personne → A |
| Finir son tour | A → personne |
| Prendre un tour sans finir le précédent | A → B, en une seule annonce |
| Round suivant, un tour en cours | A → personne, puis personne → personne, round 1 → 2 |
| Fin de rencontre, un tour en cours | aucune : seulement `deleteCombat` |

- Chez le MJ actif, `combatTurnChange` arrive après `updateCombat` ; chez les autres, avant.
- Les hooks de round du système ne partent plus. `combatStart`, `combatRound` et `combatTurn` ne partent que chez qui
  clique.
- Un boss a deux combattants réels, liés.
- Advanced Encounters n'attend pas la fin de ses règles de fin de tour avant le début du tour suivant (lu dans son
  code) : c'est le socle qui apporte l'attente (§ 5).

### Une règle d'objet au type de module, une fois ce module coupé

Un module enregistre un type d'action et un type d'événement par l'API du système ; des objets s'en servent ; le module
est coupé. Identique en Foundry 13 et 14 :

- l'objet devient **invalide** : il disparaît de la fiche et des listes, chez le MJ comme chez le joueur, avec une erreur
  en console à chaque préparation de l'acteur. C'est vrai pour un type d'action comme pour un type d'événement ;
- ses données restent en base : il revient intact quand le module est réactivé ;
- un objet dont la règle n'utilise que des types du système n'est pas touché.

Conséquence : le socle n'écrit **jamais** de règle à son type dans un objet. Ce que fait une action est dans le
catalogue du module (§ 7).

## 2. Les points « proposé » de `CLAUDE.md`

| Point | Décision proposée |
| --- | --- |
| Où ranger une donnée | Comme écrit : champ du système, sinon drapeau du module sur le document le plus précis ; jamais sous `system.` ; une valeur calculée se demande ; un événement est une annonce ; une écriture soumise à des droits est une fonction. |
| Visible sans autre module | Comme écrit : origine, durée, nom, description et changements de l'effet d'abord ; un drapeau seulement pour le montant d'Afflicted, le pouvoir de Depleted et une fin que les champs natifs ne savent pas dire (§ 3). |
| Jets et coûts en focus | Comme écrit, avec le lieu : `actor.flags['cosmere-enhanced-system']`, en mémoire (§ 4, question 3). |
| Manuel ou auto par règle | Comme écrit : un réglage du monde, un choix général puis chaque règle (§ 6). |

## 3. États

Un état est un effet du système qui porte son identifiant dans `statuses`. Le socle lit les 22 états du système et
Braced, quelle que soit la voie de la pose (fiche, palette du jeton, macro, API, objet).

| Donnée | Où |
| --- | --- |
| Source | champ natif `origin` de l'effet ; le porteur est son parent (personnage ou objet) |
| Niveau (Exhausted) | `system.stacks` de l'effet |
| Bonus et malus d'Enhanced et Diminished | changement de l'effet sur `system.attributes.<a>.bonus` |
| Montant d'Afflicted, pouvoir de Depleted | drapeau `value` de l'effet, et nom de l'effet : `Afflicted [1d4 vital]` |
| Fin | champs natifs en V14 (`duration`, `start`) quand ils savent la dire, sinon drapeau `end` ; description en clair |

Le montant écrit dans le nom reste le repli pour un effet écrit à la main, et c'est lui qui reprend les effets posés
par les modules d'origine : le socle ne lit pas leurs drapeaux.

```ts
const ces = game.modules.get('cosmere-enhanced-system').api;

// Lire
ces.states.has(actor, 'prone');
const afflicted = ces.states.get(actor, 'afflicted');
for (const instance of afflicted.instances) {
  console.log(instance.label, instance.value.formula, instance.origin?.name, instance.end);
}

// Poser : valeur, source, fin, raison
const posed = await ces.states.apply(target, 'afflicted', {
  value: { formula: '1d4', damageType: 'vital' },
  origin: item.uuid,
  end: { type: 'manual' },
  reason: { rule: 'mon-module', label: 'Lame empoisonnée', item: item.uuid },
});
if (!posed.ok && posed.refused === 'immune') ui.notifications.warn('Immunisé');

// Retirer, puis annuler
const removed = await ces.states.remove(actor, 'prone', { reason: { rule: 'prone.standUp' } });
if (removed.ok && removed.change.undo) await ces.states.restore(removed.change.undo);
```

- Sans droit sur le personnage, l'écriture est faite par le MJ actif ; sans MJ actif, elle est refusée (`noGM`).
- `apply` respecte l'immunité du système. `remove` ne retire jamais l'effet d'un objet (`item`).
- L'annulation n'existe que pour un état retiré et un niveau rendu. Les dégâts ont celle du système.

### Annonce d'un changement d'état

`cosmere-enhanced-system.stateChange`, chez tous les clients, pour toute voie de changement :

```ts
Hooks.on('cosmere-enhanced-system.stateChange', (change) => {
  // Un seul client écrit la carte : celui qui a fait le changement.
  if (change.user !== game.user.id) return;
  // change.status, change.actor, change.change ('applied', 'removed', 'level'…),
  // change.before, change.after, change.reason.rule, change.reason.label, change.undo
});
```

La raison voyage avec l'écriture : un état posé à la main a la raison `manual`.

### Fins

`StateEnd` dit quand un état finit. Le premier jalon n'applique que les fins déjà automatisées par les modules
d'origine, sans changer le jeu en V13 :

| État | Fin appliquée | Règle |
| --- | --- | --- |
| Surprised | fin du tour du porteur, s'il l'avait au début de ce tour | `surprised.turnEnd` |
| Malus de vitesse après s'être relevé | début du prochain tour du porteur | `prone.standUp` |
| Braced | déplacement, attaque, fin de la rencontre | `braced.end` |
| Exhausted | un niveau au repos long | `exhausted.longRest` |
| Empowered | repos | `empowered.rest` |
| Posture | fin de la rencontre | `stance.combatEnd` |

Les autres valeurs de `StateEnd` (rounds, fin au tour de la source) se lisent et s'écrivent dès maintenant ; leur
application en V14 par les durées natives est un travail à part.

## 4. Questions, jets et coûts

Une valeur calculée n'est jamais enregistrée.

```ts
ces.speed(actor).value;                 // vitesse nette, en pieds
ces.speed(actor).parts;                 // [{ source, label: 'Vitesse divisée par deux' }]
ces.actions(actor);                     // { actionsLost: 2, reactionsLost: 1, fastTurn: true, parts }
ces.usable(actor, item);                // { allowed: false, by: { source, label } }
ces.stance(actor);                      // 'flamestance' | null
```

### La donnée publiée sur le personnage

`actor.flags['cosmere-enhanced-system']`, **en mémoire seulement**, refaite à chaque préparation de l'acteur chez chaque
client :

```ts
{
  rolls:  [{ id: 'state:restrained', kind: 'disadvantage', source: {…}, label: 'Restrained' },
           { id: 'state:exhausted',  kind: 'penalty', value: 2, source: {…}, label: 'Exhausted [2]' },
           { id: 'stance:flamestance', kind: 'advantage', skills: ['inm'], source: {…}, label: '…' }],
  grants: [{ id: 'state:prone', kind: 'advantage', attack: 'melee', reach: true, source: {…}, label: 'Prone' }],
  costs:  [{ id: 'state:focused', resource: 'foc', delta: -1, last: true, source: {…}, label: 'Focused' }],
}
```

- `rolls` : ce qui joue par défaut sur ses propres jets. `grants` : ce qu'il donne à qui l'attaque. `costs` : ce qui
  change ses coûts. Chaque entrée dit sa source et un libellé affichable tel quel.
- La donnée ne dépend ni des cibles ni des positions. Pour un jet précis, `rolls.resolve` filtre et joint les cibles :

```ts
Hooks.on('cosmere-rpg.preAttackRollConfiguration', (options, item) => {
  const { modifiers } = ces.rolls.resolve({
    actor: item.actor,
    item,
    targets: [...game.user.targets].map((token) => token.document),
  });
  // Le module de cartes fait le reste : appliquer, expliquer, suivre les clics.
});
```

- Le socle ne touche ni à la fenêtre de jet ni au jet.

### Contribuer par un effet d'objet, sans code

Un changement d'effet, mode « Ajouter », dont la clé est `flags.cosmere-enhanced-system.rolls`, `.grants` ou `.costs`,
et dont la valeur est du JSON :

| Clé | Valeur |
| --- | --- |
| `flags.cosmere-enhanced-system.rolls` | `{"kind":"advantage","skills":["ath"]}` |
| `flags.cosmere-enhanced-system.grants` | `{"kind":"disadvantage","attack":"ranged"}` |
| `flags.cosmere-enhanced-system.costs` | `{"resource":"foc","delta":-1,"items":["dodge"]}` |

Le socle lit ces changements sur les effets appliqués, les valide et les publie avec leur source (l'effet et l'objet qui
le porte). Une valeur illisible est ignorée, avec un avertissement en console.

## 5. Tours : la fin d'un tour est réglée avant le début du suivant

Le MJ actif tient une file par rencontre. Chaque étape (`combatStart`, `roundStart`, `turnStart`, `turnEnd`,
`roundEnd`, `combatEnd`) y passe en entier avant la suivante :

1. les règles du socle pour cette étape, dans un ordre fixe ;
2. les travaux inscrits par les autres modules, dans l'ordre d'inscription, chacun attendu ;
3. l'annonce `cosmere-enhanced-system.turn`.

Un changement « A → B » devient deux étapes : la fin du tour de A, entièrement réglée, puis le début du tour de B.

```ts
Hooks.once('cosmere-enhanced-system.init', (ces) => {
  // Advanced Encounters : rafraîchir les actions après les règles du socle (Stunned posé à la fin du tour d'avant).
  ces.turns.on('turnStart', 'cosmere-advanced-encounters.refresh', async (turn) => {
    const lost = ces.actions(turn.actor);
    // …
  });
});

await ces.turns.settled();   // tout ce qui est en file est réglé
```

D'où viennent les étapes :

| | Début de tour | Fin de tour |
| --- | --- | --- |
| Avec un suivi qui tient `combat.turn` (Advanced Encounters) | `combatTurnChange` vers un combattant | `combatTurnChange` depuis un combattant ; fin de rencontre |
| Système seul | `activated` passe à vrai | le tour suivant commence, le round change ou la rencontre finit (question 2) |

- Foundry a déjà changé de tour quand la file commence : le socle n'empêche personne de cliquer. Ce qu'il garantit,
  c'est l'ordre de ses écritures et de celles des modules inscrits.
- Une règle en manuel n'attend pas le clic : l'étape l'annonce (`due`) et continue.
- Sans MJ actif, aucune étape n'est traitée.
- `turns.signal` sert à un module qui mène les tours à sa façon.

## 6. Règles : manuel ou auto

Réglage du monde `automation` : `{ default: 'manual' | 'auto', rules: { [règle]: 'manual' | 'auto' } }`. Par défaut tout
est en manuel : le module activé seul ne change rien au jeu.

Annonce `cosmere-enhanced-system.rule`, chez le MJ actif :

```ts
Hooks.on('cosmere-enhanced-system.rule', (event) => {
  if (event.phase === 'due') {
    // Manuel : une carte à bouton. Le clic, plus tard, même après un rechargement :
    //   await ces.rules.run(event.request);
  } else {
    // Auto : le socle a agi. event.label, event.changes, event.messages, event.undo
  }
});
```

- En manuel sans module de cartes : rien ne se passe, c'est l'expérience d'origine.
- En auto sans module de cartes : l'automatisation ne se voit que par Foundry et le système (texte flottant, carte de
  dégâts, jets).
- Le socle ne crée aucune carte de chat.

## 7. Catalogue, positions, actions

```ts
Hooks.once('cosmere-enhanced-system.init', (ces) => {
  ces.catalog.register('mon-module', {
    'mon-action': {
      movement: { distance: { rate: 0.5 } },
      states: [{ status: 'slowed', target: 'targets', on: 'hit', end: { type: 'turnEnd', whose: 'origin' } }],
    },
  });
});

ces.positions.distance(tokenA, tokenB);      // pieds, de bord à bord
ces.positions.enemiesWithin(token, 5);       // ennemis à côté
```

- Un module inscrit ses entrées par `system.id` en clair. La liste intégrée du socle désigne une action d'un livre par
  l'empreinte de son identifiant : SHA-256 de `cosmere-enhanced-system/catalog:<system.id>`.
- Les formes à code du fork (`compute`, `regex`) n'entrent pas dans une entrée : le catalogue est une donnée.
- Ce qu'un personnage fait est une action du système, dans le pack `cosmere-enhanced-system.actions` :
  `cac-stand-up` et `cac-treat-medicine` (identifiants gardés), `ces-regain-consciousness` (nouveau).
- Braced a l'identifiant d'état `braced`, comme aujourd'hui. Il n'est pas ajouté à la liste des états du système
  (ni palette du jeton, ni fiche) : rien ne change en V13.

## 8. Ce qui reste aux autres modules

| Module | Garde | Demande au socle |
| --- | --- | --- |
| Module de cartes | cartes, boutons, fenêtre de jet, application des jets et des coûts | `rolls.resolve`, `rolls.costs`, annonces `rule` et `stateChange`, `rules.run`, `states.restore` |
| Advanced Encounters | suivi de combat, décompte des actions et du déplacement, tour rapide ou lent | `turns.on`, `actions`, `speed`, `usable`, `catalog.find` |
| Encounter HUD | interface | `speed`, `actions`, `usable`, `states`, `positions` |

## 9. Questions à l'humain

1. **Malus de vitesse après s'être relevé.** Proposé : un effet du socle qui retire 5 au bonus de vitesse et finit au
   prochain tour. La fiche affiche alors 20 au lieu de 25 pendant ce temps : c'est visible en V13, où le malus n'était
   aujourd'hui connu que d'Advanced Encounters. Autre choix : pas d'effet, seulement la réponse de `speed()`.
2. **Tours sans Advanced Encounters.** Proposé : le tour d'un combattant finit quand le suivant commence, quand le
   round change ou quand la rencontre finit. Les modules d'origine n'avaient aucune règle de tour sans Advanced
   Encounters : c'est un comportement nouveau, en auto seulement. Autre choix : aucune règle de tour sans un suivi qui
   tient `combat.turn`.
3. **Lieu de la donnée publiée.** Proposé : `actor.flags['cosmere-enhanced-system']`, en mémoire, ce qui demande au
   socle d'envelopper la préparation de l'acteur du système. Autre choix : seulement la fonction `rolls.of(actor)`,
   sans rien sur le personnage.
4. **Validation d'ensemble** de l'API et du format des données ci-dessus.
