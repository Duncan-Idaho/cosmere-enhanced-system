# API et format des données : proposition

**Statut : proposition soumise à l'humain (issue #3), révisée après sa première relecture. Rien n'est implémenté, rien
n'est fusionné comme API avant sa validation.** Les types sont dans `src/api/types.ts` ; les exemples de ce document
sont compilés par `tests/api-examples.test.ts`.

Versions essayées : Foundry 13.351 avec `cosmere-rpg` 3.1.2, Foundry 14.371 avec le système porté que sert le banc
(3.2.0.1), fork d'Advanced Encounters 1.3.1.20.

## 1. Ce que les essais ont montré

Essais joués par le banc, en MJ et en joueur, dans les deux générations (`tests/e2e/dependencies.spec.ts`).

### Un changement d'effet qui vise un drapeau

Identique en Foundry 13 et 14, sur le personnage comme depuis un effet porté par un objet (talent, équipement, armure) :

| Changement sur `flags.cosmere-enhanced-system.…` | Résultat en mémoire                                   |
| ------------------------------------------------ | ----------------------------------------------------- |
| Ajouter `2`, puis ajouter `3`                    | `5`                                                   |
| Remplacer par `advantage`                        | `"advantage"`                                         |
| Remplacer par du JSON                            | l'objet lu                                            |
| Ajouter `["a"]`, puis `["b"]`                    | `["a", "b"]`                                          |
| Personnalisé                                     | rien d'écrit ; le hook `applyActiveEffect` est appelé |
| Au plus haut, sur un drapeau absent              | rien d'écrit                                          |

Rien n'est jamais enregistré : `actor._source.flags` reste vide. Le joueur lit la même valeur que le MJ.

Comment un changement est rangé dans l'effet :

|                | Foundry 13                                                 | Foundry 14                                              |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------- |
| Où             | `effect.changes`                                           | `effect.system.changes`                                 |
| Forme          | `{ key, value, mode, priority }`                           | `{ key, value, type, phase }`                           |
| Valeur         | toujours un texte : `"2"`, `"[\"a\"]"`                     | typée : `2`, `["a"]`                                    |
| Opération      | `mode`, un nombre : 0 personnalisé, 1 multiplier, 2 ajouter, 3 au plus bas, 4 au plus haut, 5 remplacer | `type`, un mot : `custom`, `multiply`, `add`, `downgrade`, `upgrade`, `override` |
| Écrit à l'ancienne forme | forme native                                     | converti à la création                                  |

Conséquence : un effet d'objet peut contribuer à une donnée du socle par un changement d'effet, sans code.

### Où la vitesse est lue

| Lecteur de `system.movement.<mode>.rate.value`  | Ce qu'il en fait                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| Fiche du système (3.1.2)                        | l'affiche, avec son infobulle par mode                                |
| Fenêtre « vitesse » de la fiche                 | la propose comme valeur de départ d'une vitesse fixée à la main       |
| Foundry 13 et 14                                | rien : la règle de déplacement de Foundry ne connaît aucune vitesse   |
| Système 3.2.0                                   | pas de règle de déplacement à lui (lu dans son paquet)                |
| Encounter HUD, Advanced Encounters              | grille de déplacement, budget ; aujourd'hui ils y appliquent eux-mêmes les états |

Je n'ai pas trouvé, dans Foundry 14 ni dans le système, ce qui affiche la case la plus lointaine au glisser : cela vient
d'un module ou du système porté pour la V14, que je n'ai pas lu. Dans tous les cas, ce lecteur part de la vitesse du
système.

Ce que les champs du système savent porter (essayé) :

| Règle                                              | Essai                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| −5 après s'être relevé                             | un effet sur `rate.bonus` : 25 → 20                                  |
| La moitié (Slowed, Prone)                          | un effet ne peut pas : multiplier `derived` est écrasé par le système, `value` n'a pas de mutateur |
| Zéro (Restrained, Immobilized, Unconscious)        | un effet ne peut pas tout à fait : `override` à 0 passe, mais un bonus s'y ajoute encore (0 + 10 = 10) |
| « Au plus bas » (mode d'effet)                     | il borne un seul champ enregistré, avant l'addition finale du système : sur `bonus`, +10 puis « au plus bas 0 » donne un bonus de 0 et une vitesse de 25 ; sur `derived` ou `value`, rien. « Le plus bas de 0 et de 3 + 2 » ne se dit donc pas. La vitesse n'est pas bornée à 0 : un bonus de −1000 donne −975 |

**Révisé après relecture.** Un effet ne suffit pas pour la moitié et le zéro, mais le socle peut écrire la vitesse nette
**en mémoire**, après le calcul du système, puisqu'il enveloppe déjà la préparation de l'acteur (§ 4). C'est ce qui est
proposé maintenant : le système « sait » que la vitesse d'un Restrained est 0, et tout lecteur de la vitesse en
profite. Voir § 4, « Vitesse ».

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

| Geste                                   | `combatTurnChange`                                  |
| --------------------------------------- | --------------------------------------------------- |
| Début de rencontre                      | personne → personne, round 0 → 1                    |
| Prendre son tour                        | personne → A                                        |
| Finir son tour                          | A → personne                                        |
| Prendre un tour sans finir le précédent | A → B, en une seule annonce                         |
| Round suivant, un tour en cours         | A → personne, puis personne → personne, round 1 → 2 |
| Fin de rencontre, un tour en cours      | aucune : seulement `deleteCombat`                   |

- Chez le MJ actif, `combatTurnChange` arrive après `updateCombat` ; chez les autres, avant.
- Les hooks de round du système ne partent plus. `combatStart`, `combatRound` et `combatTurn` ne partent que chez qui
  clique.
- Un boss a deux combattants réels, liés.
- Advanced Encounters n'attend pas la fin de ses règles de fin de tour avant le début du tour suivant (lu dans son
  code) : c'est le socle qui apporte l'attente (§ 5).

### Une règle d'objet dont le type vient d'un module

Le système a des « règles d'objet » : dans un objet, « quand tel événement arrive, faire telle action ». Événements et
actions sont des listes fermées (`use`, `equip`… ; `grant-items`, `execute-macro`…), qu'un module peut allonger. Le
socle pourrait ainsi ajouter une action « poser un état » et l'écrire dans les objets : c'est une règle **dont le type
vient du socle**.

Essai : un module ajoute un type d'action et un type d'événement, des objets s'en servent, puis le module est coupé.
Identique en Foundry 13 et 14 :

- ce n'est pas seulement la règle qui cesse d'agir : **l'objet entier devient invalide**. L'arme, le talent ou l'action
  disparaît de la fiche et des listes, chez le MJ comme chez le joueur, avec une erreur en console à chaque préparation
  de l'acteur ;
- ses données restent en base : il revient intact quand le module est réactivé ;
- un objet dont la règle n'utilise que des types du système n'est pas touché.

Qu'un effet du socle cesse d'agir quand le socle est coupé est normal. Qu'une arme disparaisse de la fiche ne l'est
pas. D'où la proposition :

- ce que fait une action est décrit dans le **catalogue** du socle (§ 7), par l'identifiant de l'action, et le socle agit
  à son usage (`cosmere-rpg.useItem`). Socle coupé : l'action reste sur la fiche, elle ne pose simplement plus d'état ;
- le socle n'écrit pas de règle à son type dans un objet, ni dans son pack ni dans ceux des autres ;
- qui veut écrire une règle à la main dans un objet peut se servir du type `execute-macro` du système, qui appelle
  l'API du socle : l'objet reste valide sans le socle.

## 2. Les points « proposé » de `CLAUDE.md`

| Point                     | Décision proposée                                                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Où ranger une donnée      | Champ du système s'il existe, sinon drapeau du module sur le document le plus précis ; jamais sous `system.`. **Révisé** : une valeur calculée qui ne dépend que du personnage est publiée dans ses données préparées, en mémoire ; seule une valeur qui dépend d'autre chose (une action, des cibles, des positions) se demande par une fonction. Un événement est une annonce ; une écriture soumise à des droits est une fonction. |
| Visible sans autre module | Origine, durée, nom, description et changements de l'effet d'abord ; un drapeau seulement pour le montant d'Afflicted, le pouvoir de Depleted et, en V13, la durée au format de la V14 (§ 3). |
| Jets et coûts en focus    | Donnée du personnage à `actor.flags['cosmere-enhanced-system']`, en mémoire (validé par l'humain, point 3). |
| Manuel ou auto par règle  | Un réglage du monde, un choix général puis chaque règle (§ 6). |

## 3. États

Un état est un effet du système qui porte son identifiant dans `statuses`. Le socle lit les 22 états du système et
Braced, quelle que soit la voie de la pose (fiche, palette du jeton, macro, API, objet).

| Donnée                                   | Où, et c'est la source de vérité                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Source                                   | champ natif `origin` de l'effet ; le porteur est son parent (personnage ou objet)   |
| Niveau (Exhausted)                       | `system.stacks` de l'effet                                                          |
| Bonus et malus d'Enhanced et Diminished  | changement de l'effet sur `system.attributes.<a>.bonus`                             |
| Montant d'Afflicted, pouvoir de Depleted | drapeau `value` de l'effet                                                          |
| Durée et fin                             | V14 : champs natifs `duration` et `start`. V13 : les mêmes données, drapeaux `duration` et `start` |

- Le nom de l'effet (`Afflicted [1d4 vital]`) et sa description sont l'**affichage** du drapeau, refait quand il change.
  Le nom n'est lu que pour un effet écrit à la main, sans drapeau.
- Les effets posés par `cosmere-advanced-cards` portent leur montant dans son drapeau à lui. Une **migration**, faite une
  fois par le MJ actif, les convertit au drapeau du socle (§ 8) ; le socle ne lit ensuite que le sien.

### Lire, par l'API ou par le natif

```ts
const ces = game.modules.get('cosmere-enhanced-system').api;

// Par l'API : toutes les instances d'un état, quelle que soit leur source
ces.states.has(actor, 'prone');
const afflicted = ces.states.get(actor, 'afflicted');
for (const instance of afflicted.instances) {
  console.log(instance.label, instance.value.formula, instance.origin?.name, instance.duration);
}
```

```js
// Par le natif, sans connaître l'API
actor.statuses.has('prone');
const effects = actor.appliedEffects.filter((effect) => effect.statuses.has('afflicted'));
effects[0].origin;                                         // la source
effects[0].parent;                                         // le porteur : acteur ou objet
effects[0].system.stacks;                                  // le niveau (Exhausted)
effects[0].getFlag('cosmere-enhanced-system', 'value');    // { formula: '1d4', damageType: 'vital' }
effects[0].duration;                                       // V14 : { value, units, expiry }
effects[0].getFlag('cosmere-enhanced-system', 'duration'); // V13 : la même forme
actor.system.movement.walk.rate.value;                     // la vitesse, nette quand la règle est en auto
actor.flags['cosmere-enhanced-system'].speed.walk;         // { value, system, movement, modifiers }
actor.flags['cosmere-enhanced-system'].rolls;              // ce qui joue sur ses jets (§ 4)
```

### Poser, retirer, annuler

```ts
const posed = await ces.states.apply(target, 'afflicted', {
  value: { formula: '1d4', damageType: 'vital' },
  origin: item.uuid,
  reason: { rule: 'mon-module', label: 'Lame empoisonnée', item: item.uuid },
});
if (!posed.ok && posed.refused === 'immune') ui.notifications.warn('Immunisé');

// Jusqu'à la fin du prochain tour de qui l'a posé
await ces.states.apply(target, 'slowed', {
  origin: item.uuid,
  duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
  start: { combatant: myCombatant.id },
});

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

### Durée et fin : le format de Foundry 14, dans les deux générations

**Révisé après relecture.** La durée d'un état suit la forme des effets de Foundry 14 :

```ts
duration: { value: 1, units: 'turns', expiry: 'turnEnd' }   // null partout : pas de fin automatique
start:    { combat, combatant, round, turn, time }          // d'où la durée se compte
```

- **V14** : ce sont les champs natifs de l'effet. La fenêtre d'effet de Foundry les montre et les laisse modifier, et
  c'est Foundry qui fait expirer l'effet.
- **V13** : ces champs n'existent pas (la V13 a `rounds`, `turns`, `startRound`…, sans événement de fin). Les mêmes
  données sont dans les drapeaux `duration` et `start` de l'effet, et le socle joue le rôle de Foundry 14 : il fait
  expirer l'effet au bon événement. Passer un monde de V13 à V14 revient à déplacer ces deux drapeaux vers les champs
  natifs.
- `start.combatant` dit de qui le tour compte : le porteur, ou celui qui a posé l'état (« jusqu'à la fin de son
  prochain tour »).
- Aux six événements de Foundry (`combatStart`, `combatEnd`, `roundStart`, `roundEnd`, `turnStart`, `turnEnd`) le socle
  ajoute les siens : `cosmere-enhanced-system.rest`, `.longRest` et `.moveOrAttack`.

Ce que le premier jalon applique, sans changer le jeu en V13 : les fins déjà automatisées par les modules d'origine.

| État                                 | Fin                                                      | Règle                |
| ------------------------------------ | -------------------------------------------------------- | -------------------- |
| Surprised                            | fin du tour du porteur, s'il l'avait au début de ce tour | `surprised.turnEnd`  |
| Malus de vitesse après s'être relevé | début du prochain tour du porteur                        | `prone.standUp`      |
| Braced                               | déplacement, attaque, fin de la rencontre                | `braced.end`         |
| Exhausted                            | un niveau au repos long                                  | `exhausted.longRest` |
| Empowered                            | repos                                                    | `empowered.rest`     |
| Posture                              | fin de la rencontre                                      | `stance.combatEnd`   |

Faire expirer un état posé avec une durée par l'API ou par le catalogue est le même mécanisme ; l'étendre à d'autres
états que ceux du tableau est un travail à part (hors jalon).

## 4. Données calculées

Tout ce qui ne dépend que du personnage est dans ses données préparées, **en mémoire seulement**, refait à chaque
préparation de l'acteur chez chaque client, jamais enregistré. Une fonction ne sert que quand la réponse dépend d'autre
chose : une action précise, des cibles, des positions.

```ts
actor.flags['cosmere-enhanced-system'] = {
  speed:   { walk: { value: 0, system: 25, movement: 'fixedOnly',
                     modifiers: [{ source: {…}, label: 'Restrained : vitesse nulle' }] }, swim: {…}, fly: {…} },
  actions: { actionsLost: 2, reactionsLost: 1, fastTurn: true,
             modifiers: [{ source: {…}, label: 'Stunned : 2 actions et 1 réaction en moins' }] },
  rolls:   [{ id: 'state:restrained', kind: 'disadvantage', source: {…}, label: 'Restrained' },
            { id: 'state:exhausted',  kind: 'penalty', value: 2, source: {…}, label: 'Exhausted [2]' },
            { id: 'stance:flamestance', kind: 'advantage', skills: ['inm'], source: {…}, label: '…' }],
  grants:  [{ id: 'state:prone', kind: 'advantage', attack: 'melee', reach: true, source: {…}, label: 'Prone' }],
  costs:   [{ id: 'state:focused', resource: 'foc', delta: -1, last: true, source: {…}, label: 'Focused' }],
};

ces.data(actor);            // la même donnée, par l'API
ces.usable(actor, item);    // dépend de l'action : { allowed: false, by: { source, label } }
ces.stance(actor);          // la posture en cours, lue dans le système
```

**`modifiers`** (validé par l'humain ; `parts` puis `explanations` dans les versions précédentes) : un seul mot partout.
Un modificateur est ce qui change une valeur calculée : sa source (l'effet, l'objet ou la règle, avec son UUID) et un
texte déjà traduit, affichable tel quel. La vitesse, les actions, les jets et les coûts ont chacun leur liste
`modifiers` ; ceux des jets et des coûts ont des champs en plus. C'est ce qui permet à une carte, à une infobulle ou à
la fiche de dire **pourquoi** la vitesse est 0 ou pourquoi le jet a un avantage, sans refaire le raisonnement.

### Vitesse

**Révisé après relecture.** Règle `speed.net`, en manuel ou en auto comme les autres :

- **auto** : après le calcul du système, le socle écrit la vitesse nette dans la vitesse du système, en mémoire.
  `actor.system.movement.walk.rate.value` vaut 0 pour un Restrained, la moitié pour un Slowed. La fiche, les HUD, une
  règle de déplacement : tout lecteur a la bonne valeur sans connaître le socle. Cela change ce que la fiche affiche en
  V13 : c'est voulu.
- **manuel** : la vitesse du système n'est pas touchée ; la vitesse nette n'est que dans `speed` ci-dessus.
- Dans les deux cas, `speed.<mode>.system` garde la vitesse d'avant les états, pour les rares calculs qui la veulent.
- Le −5 après s'être relevé est un effet sur le bonus de vitesse (validé, point 1) : il vaut dans les deux modes.

Ce qui demande du cas par cas, à régler avec les états (#5) et la fiche (#11), par des essais en jeu :

| Lecteur                              | Avec la vitesse nette                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Fiche                                | affiche la vitesse nette ; à signaler comme modifiée (couleur, pictogramme), comme un attribut modifié |
| Fenêtre « vitesse » de la fiche      | elle propose la vitesse courante comme vitesse fixe : elle doit partir de `speed.<mode>.system`, sinon la moitié deviendrait permanente |
| Restrained                           | vitesse 0, mais une distance fixe reste permise : `movement: 'fixedOnly'`, à lire par qui compte le déplacement |
| Encounter HUD, Advanced Encounters   | ils appliquent aujourd'hui les états eux-mêmes : leurs versions qui exigent le socle ne le font plus |

### Jets : le résultat et son explication

`rolls` dit ce qui joue par défaut sur les jets du personnage, `grants` ce qu'il donne à qui l'attaque. Pour un jet
précis, `rolls.resolve` filtre par compétence et par action, joint les cibles et leur portée, combine avantages et
désavantages, et rend **le résultat net et son explication** :

```ts
Hooks.on('cosmere-rpg.preAttackRollConfiguration', (options, item) => {
  const roll = ces.rolls.resolve({
    actor: item.actor,
    item,
    targets: [...game.user.targets].map((token) => token.document),
  });
  roll.d20;        // 'advantage' | 'disadvantage' | 'none'
  roll.penalty;    // 2
  roll.modifiers;  // l'explication, entrée par entrée :
  // [{ label: 'Prone', source: {…}, kind: 'advantage', target: 'Scene…Token…', outcome: 'applied' },
  //  { label: 'Restrained', source: {…}, kind: 'disadvantage', outcome: 'cancelled' },
  //  { label: 'Exhausted [2]', source: {…}, kind: 'penalty', value: 2, outcome: 'applied' }]
});
```

- `outcome` dit ce que chaque entrée est devenue : `applied`, `cancelled` (annulée par une entrée contraire), `spare`
  (avantage en trop pour le d20, à placer par le joueur), `partial` (une partie des cibles seulement), `note`.
- Le socle ne touche ni à la fenêtre de jet ni au jet : le module de cartes applique le résultat, l'affiche et suit les
  clics du joueur.

### Contribuer par un effet d'objet, sans code

Un changement d'effet, mode « Ajouter », dont la clé est `flags.cosmere-enhanced-system.rolls`, `.grants` ou `.costs`,
et dont la valeur est du JSON :

| Clé                                    | Valeur                                            |
| -------------------------------------- | ------------------------------------------------- |
| `flags.cosmere-enhanced-system.rolls`  | `{"kind":"advantage","skills":["ath"]}`           |
| `flags.cosmere-enhanced-system.grants` | `{"kind":"disadvantage","attack":"ranged"}`       |
| `flags.cosmere-enhanced-system.costs`  | `{"resource":"foc","delta":-1,"items":["dodge"]}` |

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
    const { actionsLost, reactionsLost } = ces.data(turn.actor).actions;
    // …
  });
});

await ces.turns.settled(); // tout ce qui est en file est réglé
```

D'où viennent les étapes :

|                                                             | Début de tour                        | Fin de tour                                                 |
| ----------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------- |
| Avec un suivi qui tient `combat.turn` (Advanced Encounters) | `combatTurnChange` vers un combattant | `combatTurnChange` depuis un combattant ; fin de rencontre  |
| Système seul (validé, point 2)                              | `activated` passe à vrai             | le tour suivant commence, le round change ou la rencontre finit |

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
      states: [
        {
          status: 'slowed',
          target: 'targets',
          on: 'hit',
          duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
          turnOf: 'origin',
        },
      ],
    },
  });
});

ces.positions.distance(tokenA, tokenB); // pieds, de bord à bord
ces.positions.enemiesWithin(token, 5); // ennemis à côté
```

- Un module inscrit ses entrées par `system.id` en clair. La liste intégrée du socle désigne une action d'un livre par
  l'empreinte de son identifiant : SHA-256 de `cosmere-enhanced-system/catalog:<system.id>`.
- Les formes à code du fork (`compute`, `regex`) n'entrent pas dans une entrée : le catalogue est une donnée.
- Ce qu'un personnage fait est une action du système, dans le pack `cosmere-enhanced-system.actions`.
- Braced a l'identifiant d'état `braced`. Il n'est pas ajouté à la liste des états du système (ni palette du jeton, ni
  fiche) : rien ne change en V13.

## 8. Identifiants et migration

**Révisé après relecture** : pas d'identifiant gardé pour éviter une migration. Un seul monde est en service.

| Donnée d'un module d'origine                                  | Devient                                                    |
| ------------------------------------------------------------- | ---------------------------------------------------------- |
| Action `cac-stand-up` (objet d'identifiant `cacStandUpAction`) | `ces-stand-up`                                             |
| Action `cac-treat-medicine`                                   | `ces-treat-medicine`                                       |
| (nouvelle)                                                    | `ces-regain-consciousness`                                 |
| Drapeau d'effet `cosmere-advanced-cards.value`                | `cosmere-enhanced-system.value`                            |
| Drapeau d'effet `cosmere-advanced-cards.braced`               | retiré : l'état `braced` de l'effet suffit                 |
| Drapeau de combattant `cosmere-advanced-encounters.standUpSpeedPenalty` | l'effet de vitesse du socle                      |
| Réglages des quatre modules                                   | réglage `automation` du socle (#4)                         |

- La migration est faite une fois, par le MJ actif, au premier lancement, puis à chaque version qui change le format
  (numéro de format dans un réglage du monde). Elle couvre les personnages, les jetons non liés, les objets du monde et
  les macros qui citent un ancien identifiant.
- Elle vit dans un seul fichier, seul endroit qui lit les données d'un autre module, comme la reprise des réglages.
- Cela remplace, dans l'issue #10, « identifiants `cac-stand-up` et `cac-treat-medicine` gardés ».

## 9. Ce qui reste aux autres modules

| Module              | Garde                                                                        | Demande au socle                                                                      |
| ------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Module de cartes    | cartes, boutons, fenêtre de jet, application des jets et des coûts           | `rolls.resolve`, `rolls.costs`, annonces `rule` et `stateChange`, `rules.run`, `states.restore` |
| Advanced Encounters | suivi de combat, décompte des actions et du déplacement, tour rapide ou lent | `turns.on`, données `actions` et `speed`, `usable`, `catalog.find`                    |
| Encounter HUD       | interface                                                                    | données `speed` et `actions`, `usable`, `states`, `positions`                         |

## 10. Décisions de l'humain et points ouverts

Validé (2026-12-24, mots de l'humain dans l'issue #3) :

1. Malus de vitesse après s'être relevé : effet sur le bonus de vitesse.
2. Sans Advanced Encounters : un tour finit quand le suivant commence, quand le round change ou quand la rencontre finit.
3. Donnée de jets et de coûts publiée sur le personnage, en mémoire.
4. La vitesse nette écrite dans la vitesse du système, en mémoire, par une règle en manuel ou en auto (§ 4). La même
   question se posera pour chaque valeur du système que le socle modifie.
5. La durée au format de Foundry 14 dans les deux générations (§ 3).
6. Le résultat d'un jet rendu avec ses modificateurs ; un modificateur se comprend seul (§ 4).
7. Nouveaux identifiants `ces-…` et migration des données des modules d'origine (§ 8).
8. Le mot `modifiers` partout.

Ouvert :

- Où ranger ce que fait une action, et comment le socle trouve la règle d'un objet (§ 1, § 7) : en discussion.
- Braced : dans la liste des états du système ou non (§ 7).
- Les annonces de règle chez le MJ actif seulement (§ 6) : pas une règle ferme, à voir au cas par cas.
- Les formes à code du catalogue (§ 7).
- La validation d'ensemble.
