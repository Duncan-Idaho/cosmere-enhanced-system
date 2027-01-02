# API et format des données : proposition

**Statut : validé par l'humain le 2026-12-24 (issue #3) ; c'est le contrat que suivent les sous-issues du jalon. En place :
`version`, `states`, `data`, `usable` (états seulement), `catalog`, `rolls`, `positions`, `stance`, `stateChange`, le réglage
`automation`, `rules` avec l'annonce `rule`, et `turns` avec l'annonce `turn`.** Changer cette API
ou ce format est une décision de l'humain. Les types sont dans
`src/api/types.ts` ; les exemples de ce document sont compilés par `tests/api-examples.test.ts`.

Versions essayées : Foundry 13.351 avec `cosmere-rpg` 3.2.1, Foundry 14.371 avec le système porté que sert le banc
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
| Fiche du système (3.2.1)                        | l'affiche, avec son infobulle par mode                                |
| Fenêtre « vitesse » de la fiche                 | la propose comme valeur de départ d'une vitesse fixée à la main       |
| Foundry 13 et 14                                | rien : la règle de déplacement de Foundry ne connaît aucune vitesse   |
| Système 3.2.1                                   | pas de règle de déplacement à lui (lu dans le code)                   |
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
  tour lent : les deux tours ne se distinguent pas (défaut du système 3.2.1).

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
pas : le socle n'écrit pas de règle à son type dans un objet. Ce que fait une action se décrit autrement (§ 7).

Une règle glissée seulement en mémoire dans la liste des règles d'un objet (essayé, V13, côté MJ) n'est pas
enregistrée, disparaît à la première mise à jour de l'objet, et n'a pas été exécutée à l'usage dans l'essai.

### Un effet rangé dans une action, comme modèle

Identique en Foundry 13 et 14. Un effet créé dans une action, non transféré (`transfer: false`) :

- n'agit pas sur le porteur de l'action : ni état, ni vitesse, ni drapeau ;
- se voit dans l'onglet d'effets de la fiche d'objet du système, chez le joueur aussi, et s'y modifie avec l'éditeur
  d'effets de Foundry ;
- copié sur le personnage avec l'action comme origine, agit : état posé, vitesse 25 → 20, modificateur publié.

Le système se sert lui-même d'effets portés par un objet et activés à l'usage (ses macros d'allomancie).

### Une condition du système qui porte ses changements

Identique en Foundry 13 et 14. Un module ajoute un changement à la définition d'une condition du système (l'entrée
Prone de `CONFIG.statusEffects`) : Prone posé à la souris par la palette du jeton porte ce changement, visible et
modifiable dans l'effet, et reste une condition du système.

### Une condition ajoutée par un module

Identique en Foundry 13 et 14. Braced déclaré par un module comme condition du système, à son démarrage : il est dans
la palette du jeton et la liste de la fiche (18 conditions au lieu de 17), il a son champ d'immunité, que le système
respecte ; module coupé, un Braced déjà posé reste valide.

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

### Ce qu'un état fait est écrit dans son effet

**Révisé après relecture.** Pas de table cachée : ce qu'une condition change est une liste de **changements de
l'effet**, que l'on voit et que l'on modifie dans l'éditeur d'effets de Foundry.

| Clé du changement, mode « Ajouter »        | Valeur (JSON)                                         | Exemple            |
| ------------------------------------------ | ----------------------------------------------------- | ------------------ |
| `flags.cosmere-enhanced-system.rolls`      | `{"kind":"disadvantage"}`                             | Restrained         |
| `flags.cosmere-enhanced-system.rolls`      | `{"kind":"penalty","value":1,"perLevel":true}`        | Exhausted          |
| `flags.cosmere-enhanced-system.grants`     | `{"kind":"advantage","attack":"melee","reach":true}`  | Prone              |
| `flags.cosmere-enhanced-system.grants`     | `{"kind":"disadvantage","attack":true,"anyTarget":true}` | Braced             |
| `flags.cosmere-enhanced-system.costs`      | `{"resource":"foc","delta":-1,"last":true}`           | Focused            |
| `flags.cosmere-enhanced-system.speed`      | `{"kind":"half"}`, `{"kind":"fixedOnly"}`, `{"kind":"none"}` | Slowed, Restrained, Immobilized |
| `flags.cosmere-enhanced-system.actions`    | `{"actionsLost":2,"reactionsLost":1}`, `{"fastTurn":false}` | Stunned, Surprised |

- Le socle complète la définition de chaque condition du système (`ces.states.definitions`). Une condition posée par
  la fiche, la palette du jeton, une macro ou l'API porte donc les mêmes changements.
- Un effet qui porte une condition **sans** le numéro de définition du socle (écrit à la main, posé avant le socle, porté
  par une blessure) prend la définition courante. Un effet qui le porte fait foi tel qu'il est, même modifié : c'est ce
  qui permet de changer ce que fait Prone pour un seul personnage.
- Quand une définition est corrigée dans une version suivante, une migration met à jour les effets qui n'ont pas été
  modifiés.
- N'importe quel effet peut porter ces changements, avec ou sans condition : c'est ainsi qu'un objet, un talent ou un
  effet créé par le MJ donne un avantage, change un coût ou réduit la vitesse, sans code.

Précisions de l'implémentation (#5) :

- Un état à valeur posé sans elle (à la main, par la palette) se lit avec une valeur vide : `{ formula: '', damageType: '' }`,
  `{ attribute: '', amount: 0 }` ou `{ power: '' }`.
- Poser un état déjà là, avec la même fin, n'écrit rien : `ok`, avec `before` égal à `after`, sans annonce. Une durée
  comptée en rounds posée à un autre round est une autre fin : les deux effets coexistent, et le plus long reste.
- Le même état présent deux fois ne compte qu'une fois dans `rolls`, `grants` et `costs` ; les niveaux s'additionnent. Les
  actions perdues ne se cumulent pas d'un état à l'autre : la plus grande perte compte.
- `text` peut être une clé de traduction : elle est traduite quand la donnée est publiée. `perLevel` est déjà appliqué dans
  l'entrée publiée.
- Foundry n'applique pas lui-même les changements de ces cinq clés : le socle les lit sur les effets et les publie.

Une condition sert à être **reconnue** : un nom que l'on interroge (« est-il Prone ? »), une icône, la pose à la main.
Ses changements disent ce qu'elle **fait**. Un effet peut avoir l'un, l'autre ou les deux.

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

- Sans droit sur le personnage, l'écriture est faite par le MJ actif ; sans MJ actif, elle est refusée (`noGM`), et une
  carte le dit à tous (§ 6, « Sans MJ : la carte d'alerte »).
- `apply` respecte l'immunité du système. `remove` ne retire jamais l'effet d'un objet (`item`).
- L'annulation n'existe que pour un état retiré et un niveau rendu. Les dégâts ont celle du système.

#### Poser à la main, depuis un module d'interface

Ajouté par la décision de l'humain du 2026-12-26 (issue #46). `states.manage` est le geste de la fiche et de la palette du
jeton : même fenêtre (valeur, effets à retirer), même réglage, même écriture. Depuis la 1.4.0 (issue #49), elle ne demande plus
la fin : poser un état sans valeur est un interrupteur, une durée appartient à l'effet qui maintient l'état.

```ts
// Un clic sur un état ; `overlay` : en surimpression du jeton, comme le clic droit de la palette (facultatif)
if (!(await ces.states.manage(actor, status, { overlay }))) {
  await actor.toggleStatusEffect(status, { overlay });
}
```

- `true` : le socle a pris le geste, l'appelant ne fait rien de plus. La promesse attend la fermeture de la fenêtre, validée
  ou annulée ; elle ne dit pas si un état a changé (`stateChange` l'annonce). Aussi `true` : l'immunité vient d'être dite à
  l'utilisateur, ou cette fenêtre est déjà ouverte.
- `false`, tout de suite et sans rien faire : l'appelant garde son clic. État sans valeur (tous sauf Afflicted, Enhanced,
  Diminished et Depleted) ou inconnu du socle, réglage `sheet` coupé, ou utilisateur qui n'est pas propriétaire du personnage.
- Pour poser sans rien demander : `states.apply`.

#### Choisir la fin

Ajouté par l'issue #44. `duration` dit l'attente, `start.combatant` de qui les tours comptent (le porteur, par défaut) :

| Fin                                    | `duration`                                         |
| -------------------------------------- | -------------------------------------------------- |
| fin du tour en cours de ce combattant  | `{ value: 0, units: 'turns', expiry: 'turnEnd' }`  |
| fin de son prochain tour               | `{ value: 1, units: 'turns', expiry: 'turnEnd' }`  |
| début de son prochain tour             | `{ value: 1, units: 'turns', expiry: 'turnStart' }` |
| fin de la rencontre, de la scène, repos | `{ expiry: 'combatEnd' }`, `{ expiry: 'cosmere-enhanced-system.sceneEnd' }`… |
| une durée du monde                     | `{ value: 10, units: 'minutes' }`                  |

- « Prochain tour » : dans ce round s'il n'a pas encore joué, sinon au suivant, qu'il y joue vite ou lentement. Les deux
  tours d'un boss avec Advanced Encounters comptent chacun.
- **Ce qui est rangé** : Foundry compte les tours de tout le monde dans l'ordre de la liste, ce qui est faux ici. À la pose
  pendant une rencontre, le socle range donc l'attente en rounds, sur un combattant précis : `{ value: 1, units: 'rounds',
  expiry: 'turnEnd' }`. C'est ce que rend `states.get`, et ce que Foundry montre. Un effet créé sans l'API est traité de même.
- **Foundry 13** (#24) : une durée comptée en tours, ou en rounds avec une étape de rencontre pour `expiry`, finit au même
  moment qu'en Foundry 14. N'y finissent pas seules : une durée du monde (minutes, heures), des rounds comptés hors rencontre,
  et l'effet d'un objet, jamais touché.
- **« N rounds »**, sans `expiry` (`{ value: 1, units: 'rounds' }`), dans les deux générations (#24) : l'état finit au début de la
  même phase du round dit (personnages rapides, PNJ rapides, personnages lents, PNJ lents), au premier tour de cette phase ou
  d'une phase plus tardive ; si personne n'y joue, avec ce round. La phase est celle du tour en cours à la pose, notée dans le
  drapeau `phase` de l'effet (0 à 3, dans cet ordre) ; posé entre deux tours, `phase` vaut `null` et l'état finit au début du
  round. Un boss du système seul, dont les deux tours ne se distinguent pas, compte comme lent.

À la fin de sa durée, l'état est **retiré** et annoncé par `stateChange`, avec la raison `duration` :

```ts
Hooks.on('cosmere-enhanced-system.stateChange', (change) => {
  if (change.user !== game.user.id || change.reason.rule !== 'duration') return;
  // « removed » : retiré ; « suspended » : porté par un objet, il reste, sans agir.
  // change.isActive : le personnage a encore cet état, par une autre source.
  // change.before.label, change.before.origin, change.undo (absent pour un objet)
});
```

Remis par `states.restore`, un état fini par sa durée revient sans durée : il reste jusqu'à ce qu'on le retire.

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

- **V14** : ce sont les champs natifs de l'effet. La fenêtre d'effet de Foundry les montre et les laisse modifier. Pour les
  étapes d'une rencontre, c'est le socle qui fait expirer l'effet, dans sa file (§ 5) : Foundry se trompe de tour, avec le
  système seul (il croit que le premier de la liste joue) comme avec Advanced Encounters (il n'annonce rien quand un tour
  finit). Pour le temps du monde, Foundry choisit et le socle fait finir.
- **V13** : ces champs n'existent pas (la V13 a `rounds`, `turns`, `startRound`…, sans événement de fin). Les mêmes
  données sont dans les drapeaux `duration` et `start` de l'effet, et le socle joue le rôle de Foundry 14 : il fait
  expirer l'effet au bon événement. Passer un monde de V13 à V14 revient à déplacer ces deux drapeaux vers les champs
  natifs.
- `start.combatant` dit de qui le tour compte : le porteur, ou celui qui a posé l'état (« jusqu'à la fin de son
  prochain tour »).
- Aux six événements de Foundry (`combatStart`, `combatEnd`, `roundStart`, `roundEnd`, `turnStart`, `turnEnd`) le socle
  ajoute les siens : `cosmere-enhanced-system.rest`, `.longRest`, `.moveOrAttack` et `.sceneEnd`
  (§ 3, « Fin de scène »).

Précisions de la V14 (#44) :

- À l'expiration, un état posé sur le personnage est **retiré**, comme un effet posé par une action du socle. Un autre effet
  sans état garde le comportement de Foundry : marqué expiré, sans action. L'effet d'un objet n'est jamais supprimé ; il finit
  marqué, et seulement si son `start` est écrit (Foundry ne le remplit pas pour un objet).
- La rencontre finie, ce qui se compte sur ses tours ou ses rounds finit avec elle.
- Le combattant attendu ne joue pas (vaincu, retiré, oublié) : l'état finit avec le round où il aurait dû jouer, et au plus
  tôt un round après la pose.
- Sans MJ actif, aucune étape de rencontre n'est traitée (§ 5) : rien n'expire en rencontre.
- Système seul, boss : ses deux tours comptent pour un (§ 5).
- **Pose à la main** : l'état est posé sans durée, et rien n'est demandé. Pour lui en donner une, la saisir dans la fenêtre
  d'effet de Foundry, onglet « Durée ».
- **Durée saisie dans la fenêtre d'effet de Foundry** (#49), ou écrite par une macro ou un autre module sans `start` : les tours
  comptés sont ceux du combattant qui joue à ce moment, sinon ceux du porteur. Donnée à un effet qui n'en avait pas, ou
  redonnée en tours, elle se compte à partir de la saisie, pas de la pose. Des tours sans événement finissent à la fin du tour.
- **Un effet qui se maintient** (#55, § 7, drapeau d'effet `maintain: true`) : ses « N rounds » finissent au tour de son porteur, où
  celui-ci peut les prolonger, et non dès le début de la phase (décision de l'humain du 2027-01-01). Il dure donc un peu plus que le
  livre ne le dit : le temps que les autres jouent avant lui. Sans tour dans ce round, mort ou Unconscious, ou si l'action n'existe
  plus, la règle générale s'applique.

Ce que le premier jalon applique, sans changer le jeu en V13 : les fins déjà automatisées par les modules d'origine.

| État                                 | Fin                                                      | Règle                |
| ------------------------------------ | -------------------------------------------------------- | -------------------- |
| Surprised sans durée propre          | fin du tour du porteur, s'il l'avait au début de ce tour | `surprised.turnEnd`  |
| Malus de vitesse après s'être relevé | début du prochain tour du porteur                        | `prone.standUp`      |
| Braced                               | déplacement, attaque, fin de la rencontre                | `braced.end`         |
| Exhausted                            | un niveau au repos long                                  | `exhausted.longRest` |
| Empowered                            | repos                                                    | `empowered.rest`     |
| Posture                              | fin de la rencontre                                      | `stance.combatEnd`   |

Faire expirer un état posé avec une durée par l'API ou par le catalogue est le même mécanisme.

**Surprised avec sa propre durée** (#73, décision de l'humain du 2026-12-27) : la durée écrite dans le talent l'emporte.
`surprised.turnEnd` laisse un effet qui porte une durée (liste intégrée, catalogue, objet, API, fenêtre d'effet en V14) ; il
finit à sa durée, en manuel comme en auto. Un autre Surprised, sans durée, finit à la fin du tour du porteur, et l'état reste
affiché tant qu'il en reste un : les textes `due` et `done` le disent. En **V13**, une durée sans compte (« jusqu'au début
de son prochain tour ») n'est laissée que jusqu'au round qui suit la pose, si elle attend un tour ou un round qui n'est pas
venu ; une durée comptée qui n'y finit pas seule (minutes) garde la fin générale, pour que l'état ne
reste pas toujours.

### Fin de scène

Geste du MJ, ajouté à l'API par la décision de l'humain du 2026-12-24 (issue #16) :

```ts
await ces.scene.end(); // scène active et personnages des joueurs
await ces.scene.end([token]); // ces personnages (acteurs ou jetons) seulement
```

- Retire Empowered, que les règles lient à la scène, et fait finir tout effet du personnage dont la durée nomme
  `cosmere-enhanced-system.sceneEnd` : n'importe quel effet peut avoir cette fin. L'effet d'un objet n'est jamais
  touché. Determined et Focused ne partent que s'ils ont cette durée (décision de l'humain du 2026-12-25).
- La fin de scène est annoncée aux modules, chez le MJ qui l'a demandée, après le retrait des états et même quand rien
  n'est levé : `Hooks.on('cosmere-enhanced-system.sceneEnd', ({ actors, changes }) => …)`.
- Sans cibles : les jetons de la scène Foundry active et les personnages qu'un joueur possède, même sans jeton.
- Chaque retrait est annoncé par `stateChange`, avec la raison `scene.end`. Un état de scène retiré peut être remis
  (`undo`). Un autre effet à durée `sceneEnd` finit comme à tout événement (§ 3) : en V14, sans état, il reste, marqué expiré.
- Chez un joueur, rien n'est fait et l'appel rend `null`. Sans appel, rien ne change au jeu : le socle ne devine pas la
  fin d'une scène.
- Le bouton « Fin de scène » des outils de jeton, visible du MJ seul, appelle cette fonction avec les jetons
  sélectionnés, ou sans cibles si rien n'est sélectionné.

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
            { id: 'state:exhausted',  kind: 'penalty', value: 2, source: {…}, label: 'Exhausted (2)' },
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

Précisions de l'implémentation de la fiche (#11), réglage du monde `sheet` (actif par défaut, coupe toutes les greffes) :

- La vitesse est marquée quand elle diffère de la vitesse enregistrée, sans état ni effet ; l'infobulle dit ce qui joue.
  Tous les modes à 0, la fiche du système n'afficherait rien : elle affiche 0.
- La fenêtre « vitesse » du système enregistre toute la donnée préparée, bonus des effets compris. Quand un état ou un effet
  joue, elle travaille sur une copie : la base d'avant les états, et le seul bonus enregistré. Un −5 passager ne devient donc
  pas permanent. Sans état ni effet, elle n'est pas touchée.
- La fenêtre d'un état à valeur pose et retire par la même écriture que `states.apply` et `states.remove`.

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
  //  { label: 'Exhausted (2)', source: {…}, kind: 'penalty', value: 2, outcome: 'applied' }]
});
```

- Une entrée donnée par une partie seulement des cibles est `partial` et ne compte pas ; un jeton caché ne donne rien.
  Exception : une entrée `anyTarget` (Braced) compte dès qu'une cible la donne (décision de l'humain, #53). Elle reste
  dite `partial`, avec sa `target`, pour qu'un module nomme les cibles : le résultat net (`d20`, `plot`, `bonus`…) la
  comprend déjà, un module ne la rajoute pas.
- Un attaquant sans jeton sur la scène n'a pas de place à mesurer : son attaque de mêlée est tenue à portée (Prone donne
  l'avantage). Une cible sans jeton ne donne rien qui demande l'allonge.
- `label` et `source.label` n'ont jamais de crochets (`Exhausted [-2]` devient `Exhausted (-2)`) : ils peuvent servir de
  légende à un terme de jet. Le nom de l'effet ne change pas.
- Une attaque dont le type n'est pas dit et dont le texte parle de portée sans dire d'allonge ne reçoit pas un avantage de
  mêlée : l'entrée est une `note`.
- `outcome` dit ce que chaque entrée est devenue : `applied`, `cancelled` (annulée par une entrée contraire), `spare`
  (avantage en trop pour le d20, à placer par le joueur), `partial` (une partie des cibles seulement), `note`.
- Le socle ne touche ni à la fenêtre de jet ni au jet : le module de cartes applique le résultat, l'affiche et suit les
  clics du joueur.

### Contribuer par un effet, sans code

Ce sont les mêmes changements que ceux des conditions (§ 3) : n'importe quel effet, sur le personnage ou dans un de ses
objets, peut porter `rolls`, `grants`, `costs`, `speed` ou `actions`. Le socle les lit sur les effets appliqués, les
valide et les publie avec leur source (l'effet et l'objet qui le porte). Une valeur illisible est ignorée, avec un
avertissement en console.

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

Précisions de l'implémentation (#6) :

- Les règles du socle, dans l'ordre. Début de rencontre : Surprised d'une blessure (au choix « début de combat »), fin
  des effets dont la durée nomme `combatStart`, investiture d'Empowered. Début de tour : fin des effets à `turnStart`
  (le malus de vitesse d'après s'être relevé), relevé des Surprised que le personnage porte, investiture d'Empowered,
  dépense de ses infusions (§ 11).
  Fin de tour : dépense des infusions restée en attente (§ 11), fin de Surprised (celui d'une blessure compris, avec un suivi des tours), dégâts d'Afflicted, fin des
  effets à `turnEnd`. Fin de round : Surprised d'une blessure, fin des effets à `roundEnd`, infusions des auteurs sans tour. Fin de rencontre :
  Surprised d'une blessure, fin des effets à `combatEnd`, fin de Braced, fin de la posture (#25). Ce qu'une règle
  déclenche à son tour (des dégâts qui font tomber à 0) est réglé avant l'annonce `turn` : à la fin du tour annoncée, le
  personnage est déjà Unconscious ; à l'annonce `combatEnd`, Braced et la posture sont finis.
- Une rencontre supprimée sans avoir été lancée n'a ni étape ni annonce `turn` ; Braced, la posture et le Surprised
  d'une blessure y finissent quand même.
- La fin de tour d'un personnage inconscient n'a pas de règle : l'annonce `turn` (`turnEnd`, avec `actor`, `token` et
  `combatant`) suffit au rappel du module de cartes.
- Un travail inscrit qui ne finit pas est abandonné après 30 s, avec une erreur en console : la file continue.
- `turns.settled` et `turns.signal` appelés ailleurs que chez le MJ actif lui sont transmis. `turns.current` se lit chez
  tous.
- **Système seul, boss** : le système 3.2.1 écrit le même drapeau pour ses deux tours ; un seul tour par round est vu,
  avec `speed: null`, et Afflicted agit à la fin de ce tour, quel que soit `afflictedBossTurns`. Si le système distingue
  le tour rapide (`bossFastActivated`), `speed` vaut `fast` puis `slow` et le réglage s'applique.
- **Système seul, MJ rechargé pendant un tour** : rien ne dit de qui c'était le tour ; la fin de ce tour n'est pas vue.
- Fin de rencontre : le tour en cours finit d'abord (`turnEnd`), puis `combatEnd`.
- Retour au round précédent : rien n'est rejoué.
- Surprised : les effets que le personnage porte au début de son tour sont notés dans un drapeau de son combattant
  (`surprisedAtTurnStart`, interne : il peut changer sans préavis). Un Surprised reçu pendant le tour reste à la fin de
  ce tour ; celui d'un objet n'est jamais retiré ; celui qui porte sa propre durée finit à sa durée (§ 3).
- Afflicted : une règle par effet (`request.data` : `effect`, `formula`, `damageType`). Le jet est une carte du système,
  les dégâts passent par `actor.applyDamage`, avec sa carte et son annulation.
- `disoriented.vision` n'a pas d'annonce `rule` : c'est un état des jetons, tenu à jour tant que la règle est en auto. Le
  drapeau du jeton `disorientedVision` (`{ original, limit }`) garde sa vision d'origine. Chez le joueur, la vision des
  jetons est activée en mémoire seulement quand la scène ne l'a pas. Les autres jetons du
  joueur, qui ne lui donnent plus la vue, restent dessinés (leur emprise seule, grisée) et cliquables : en sélectionner un
  rend la vue.

## 6. Règles : manuel ou auto

Réglage du monde `automation` : `{ default: 'manual' | 'auto', rules: { [règle]: 'manual' | 'auto' } }`. Par défaut tout
est en manuel : le module activé seul ne change rien au jeu.

Annonce `cosmere-enhanced-system.rule`, chez un seul client, celui qui joue la règle :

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
- Le socle ne crée que deux cartes de chat, visibles de tous : « Décider plus tard » (§ 11) et, quand cette décision ne peut pas être
  prise faute de MJ, l'alerte qui le dit.

Précisions de l'implémentation (#6) :

- **Où une règle se joue** (décisions de l'humain du 2026-12-25, #39) : elle s'écrit et s'annonce chez un seul client, même
  quand plusieurs joueurs possèdent le personnage.
  - **Un geste** (action, attaque, déplacement du jeton, repos, changement de la santé, carte de blessure) : chez qui le fait,
    s'il a des droits sur le personnage et sur ceux que la règle écrirait. Sinon, chez le MJ actif.
  - **Ce qui n'est pas un geste** (étapes de tour du § 5, vision de Disoriented) : chez le MJ actif.
  - **`rules.run`**, quel que soit le mode : chez le MJ actif, qui peut mettre à jour la carte d'où vient le clic, sauf
    `injury.state`, jouée chez qui clique et lance le dé, et `action.maintain`, qui utilise l'action chez qui clique. Une règle qui n'a plus lieu d'être (l'état est déjà parti)
    n'annonce rien et rend `null`.
  - **Sans MJ actif** : tout geste et `rules.run` se jouent chez ce client, s'il a des droits sur le personnage ; sinon rien,
    et `rules.run` rend `null`. Une action laisse alors les cibles que ce joueur ne possède pas.
  - Une écoute de `rule` ne doit donc pas supposer qu'elle est chez un MJ.

### Sans MJ : la carte d'alerte

Quand l'absence de MJ fait refuser un geste ou laisse un mauvais état, le socle poste une carte de chat que tous les joueurs
voient (décisions de l'humain du 2026-12-30, #89 et #103) : ce qui n'a pas eu lieu, sur quels personnages, et comment le
régler à la main. Le client à qui la perte arrive la poste, et lui seul ; **une seule carte par cause**, tant qu'aucun MJ
n'est revenu. Rien avec un MJ connecté, ni quand le joueur a les droits qu'il faut.

| `cause` | Quand |
| --- | --- |
| `state` | poser, retirer ou remettre un état sur le personnage d'un autre |
| `rule` | une règle (`rules.run`, ou en auto) sur un personnage sans droits |
| `action` | une action qui laisse des cibles que le joueur ne possède pas |
| `infusion` | un geste de `infusions` refusé (`noGM`) |
| `placement` | une pose refusée (investiture rendue), ou des cibles en plus laissées |
| `upkeep` | des infusions qui ne peuvent pas dépenser, faute de droits sur leur porteur |
| `orphans` | des cibles en plus restées sans origine |
| `points` | les points d'une infusion perdus, faute d'héritière |
| `adopted` | une infusion arrivée chez un joueur sans entrer dans la liste de son auteur |
| `later` | la dépense laissée en attente (§ 11) |
| `combat` | une rencontre qui avance : une carte par rencontre, qui nomme qui a des infusions, un état à échéance ou une règle d'étape en auto |

L'annonce `cosmere-enhanced-system.noGM` part chez le client qui a posté la carte :
`{ cause, actors /* UUID */, text /* traduit */, user }`. La vision d'un Disoriented et le Surprised d'une blessure ne
s'alertent pas : ils attendent le MJ et se règlent à son retour, ou avec la rencontre.

- Une règle en auto qui ne peut pas agir seule (Afflicted sans montant lisible) est annoncée `due`, avec `mode: 'auto'`.
- Les règles d'un même personnage passent l'une après l'autre.
- Un réglage du monde à choix accompagne une règle quand « manuel ou auto » ne suffit pas, sous elle dans la fenêtre
  « Automatisation ». `afflictedBossTurns` (`fast`, `slow` par défaut, `both`) : à la fin de quel tour d'un boss Afflicted
  fait ses dégâts. `stanceOnUse` (`rule` par défaut, `always`, `never`), sous `action.use` : la prise de posture par
  l'action d'un talent suit la règle, ou un choix contraire repris de l'ancien réglage des postures.
- Faire finir les états sur un événement est une seule fonction interne, pour tous les événements (tour, round,
  rencontre, repos, déplacement ou attaque). En V13 l'effet est supprimé ; en V14 un état
  l'est aussi, et un effet sans état reste marqué (§ 3). L'effet d'un objet n'est jamais supprimé.
  En V13, une durée du monde (minutes, heures) ne finit pas seule.

Repos, santé à 0, blessures et retour à la vie (#7) :

| Règle                | Se déclenche                                      | Fait                                                                                   | `request.data`                     |
| -------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------- |
| `exhausted.longRest` | repos long                                        | un niveau en moins sur le plus haut Exhausted posé sur le personnage                   | `{ rest }`                         |
| `empowered.rest`     | repos d'un personnage joueur                      | retire l'Empowered posé sur le personnage                                              | `{ rest }`                         |
| `health.zero`        | la santé passe de plus de 0 à 0                   | pose Unconscious et Prone, sauf immunité                                               | `{}`                               |
| `health.recover`     | la santé repasse au-dessus de 0, Unconscious posé | retire Unconscious ; Prone reste                                                       | `{}`                               |
| `injury.state`       | la carte de blessure du système ajoute sa blessure | complète la blessure (type, durée, icône), tire son effet et range l'état dedans       | `{ injury, message, type, img, user }` |
| `life.return`        | jamais d'elle-même : par `rules.run`              | retire Dead, désactive celui de la blessure mortelle, le combattant n'est plus vaincu | `{}`                               |

- `health.zero` et `health.recover` valent pour les personnages et les adversaires, quelle que soit la voie (dégâts, soin,
  fiche, barre du jeton). Des dégâts reçus à 0 ne déclenchent rien : le système les annonce (`cosmere-rpg.applyDamage`).
- `injury.state` : le tirage est celui de la table du système, et son message celui de Foundry pour une table, visible par
  les mêmes personnes que la carte de blessure ; il est dans `messages` de l'annonce. Il est signé par `user`, qui a cliqué
  sur la carte, même lancé chez le MJ actif ; sans `user`, par le MJ.
- `empoweredRest` (`rest` par défaut, `long`) : le repos qui finit Empowered.
- `injurySurprised` (`injury` par défaut, `combat`) : Surprised tant que dure la blessure, ou du début de chaque rencontre
  à la fin du premier tour. Hors de ces moments, l'effet de la blessure est désactivé ; chaque changement est annoncé par
  `stateChange` (`resumed`, `suspended`), avec la raison `injury.state`.
- Après ces règles, un repos fait finir les états dont la durée nomme `cosmere-enhanced-system.rest` ou `.longRest`.

## 7. Ce que fait une action

**Révisé après relecture.** Tout ce qui se décrit est une donnée visible ; le code ne garde que la logique.

Une action se décrit avec ces briques :

| Brique                                   | Où, dans un objet que l'on peut modifier                               |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| Les effets posés à l'usage               | des effets rangés dans l'action, non transférés, avec le drapeau `apply` (sur soi ou sur les cibles, à l'usage, à la touche, ou à la touche ou à l'effleurement) |
| Les conditions retirées à l'usage        | drapeau `action` de l'objet : `removes`                                |
| Ce qu'il faut pour l'utiliser            | drapeau `action` de l'objet : `requires` (conditions exigées, interdites, rang de compétence ; `targets` : conditions de chaque cible) |
| Permise malgré un état                   | drapeau `action` de l'objet : `allowedWhile`                           |
| Une règle proposée à l'usage             | drapeau `action` de l'objet : `offers` (`life.return`, au besoin avec un talent) |
| Ce qu'elle pose se maintient             | drapeau `action` de l'objet : `maintain` (#55, plus bas)               |

« Se relever », action du socle, sans code :

```ts
// drapeau de l'action
{ action: { requires: { has: ['prone'], lacks: ['restrained', 'immobilized', 'unconscious'] },
            removes: [{ status: 'prone', from: 'self' }] } }
// et, rangé dans l'action, visible dans son onglet d'effets : l'effet « vitesse −5 jusqu'au prochain tour »
//   changement : system.movement.walk.rate.bonus, ajouter, -5
//   durée : { expiry: 'turnStart' }, drapeau apply : { target: 'self', on: 'use' }
```

Un objet complet (#50), fictif : il ne vise que des morts, propose leur retour à la vie à qui a un certain talent, se fait
même Unconscious, et coûte à qui l'utilise son état Focused et sa vitesse. C'est la donnée d'un objet, telle qu'une macro la crée ou qu'un compendium la garde.

```ts
await actor.createEmbeddedDocuments('Item', [{
  name: 'Second souffle',
  type: 'action',
  system: {
    id: 'mon-second-souffle',
    activation: { type: 'utility', cost: { type: 'act', value: 2 },
                  consumption: [{ type: 'resource', resource: 'foc', value: { min: 1, max: 1, actual: 1 },
                                 matchDocument: { steps: [{ target: 'ancestor', documentType: 'Actor',
                                                            matchBy: 'document-type' }] } }] },
  },
  flags: { 'cosmere-enhanced-system': { action: {
    // qui l'utilise a un rang de Médecine ; chaque cible est Dead
    requires: { skillRank: { skill: 'med', min: 1 }, targets: { has: ['dead'] } },
    removes: [{ status: 'focused', from: 'self' }],
    allowedWhile: ['unconscious'],
    offers: [{ rule: 'life.return', talent: 'mon-talent' }],
  } } },
  // posé sur soi à l'usage
  effects: [{ name: 'Essoufflé', transfer: false, statuses: ['slowed'],
              flags: { 'cosmere-enhanced-system': { apply: { target: 'self', on: 'use' } } } }],
}]);
```

Une action qui réveille autrui s'écrit de même : `requires: { targets: { has: ['unconscious'] } }` et
`removes: [{ status: 'unconscious', from: 'targets' }]`.

**Reprendre conscience** : une action qui retire Unconscious à **soi** (`from: 'self'`) rend aussi 1 de santé à qui est
à 0, comme le dit la règle ; au-dessus de 0, la santé n'est pas touchée, et réveiller autrui n'en rend pas. Annuler le
retrait (`states.restore`) remet la santé à 0 si elle est restée à 1.

- **`requires.targets`** : les cibles sont celles que vise l'utilisateur au moment du clic. **Toutes** doivent convenir ;
  sinon l'usage est refusé avant toute dépense, et l'avertissement nomme la première qui ne convient pas
  (rien n'est fait à moitié). **Sans cible, l'usage est refusé** aussi. `usable` n'en juge pas
  (la fiche ne grise pas une action selon les cibles) : un module qui veut le montrer lit `catalog.find(item).requires`.
- **`allowedWhile`** : les états malgré lesquels l'action reste permise, quand leur effet ne laisse que quelques actions
  (`only`, § 3). Un état de `requires.has` l'est d'office : exiger d'être Unconscious, c'est être permise à un
  Unconscious. La liste `only` d'un effet garde son sens (des empreintes) ; celle d'Unconscious est maintenant vide, et
  un effet posé avant garde la sienne.
- **`offers`** : `life.return` est proposée (`due`, même en auto) pour chaque cible *Dead*. `talent` : seulement si qui
  l'utilise a ce talent, dit par son `system.id` ou par l'empreinte de celui-ci (liste intégrée).
- **Ce qui est écrit l'emporte**, et tout le reste est remplacé d'un bloc, sauf `allowedWhile` et `offers` : absents de
  l'objet (ou de l'entrée d'un module), ils viennent de la source suivante, pour qu'une action d'un livre que l'on décrit
  soi-même ne les perde pas. Une liste vide (`[]`) les coupe.

**Le contenu que l'on ne peut pas modifier** (système, livres) se décrit de la même façon, mais dans une liste : celle
du socle, où une action d'un livre est désignée par l'empreinte de son identifiant, ou le catalogue qu'un module
inscrit, par identifiant en clair.

```ts
// Brace, action du système, dans la liste intégrée
{ applies: [{ status: 'braced', target: 'self', on: 'use' }] }

Hooks.once('cosmere-enhanced-system.init', (ces) => {
  ces.catalog.register('mon-module', {
    'mon-action': {
      movement: { distance: { rate: 0.5 } },
      applies: [{ status: 'slowed', target: 'targets', on: 'hit',
                  duration: { value: 1, units: 'turns', expiry: 'turnEnd' }, turnOf: 'origin' }],
    },
  });
});
```

**Quand l'effet se pose** (`on`) :

| Valeur  | Sens                                                            |
| ------- | --------------------------------------------------------------- |
| `use`   | à l'usage                                                       |
| `hit`   | sur les cibles touchées seulement                               |
| `graze` | sur les cibles touchées ou effleurées (*hit or graze*, depuis la 1.7.0) |

`hit` et `graze` sont toujours proposés (`due`), jamais joués d'office : le socle ne connaît pas l'issue de l'attaque. Un
module qui lit `on` traite une valeur qu'il ne connaît pas comme une condition à laisser juger au joueur, sans dire que
l'état ne s'applique pas.

### Une durée tirée des rangs, et le maintien (#55)

Décisions de l'humain du 2027-01-01.

```ts
'mon-puiser': {
  applies: [{ status: 'enhanced', target: 'self', on: 'use', value: { attribute: 'str', amount: 1 },
              duration: { value: { ranks: 'ath' }, units: 'rounds' } }],
  maintain: { cost: { type: 'fre' } },
},
'mon-stocker': { removes: [{ status: 'enhanced', from: 'self', by: 'mon-puiser' }] },
```

- **`duration.value: { ranks }`** : autant que les rangs de qui utilise l'action, au moins 1, lus **à la pose**. L'effet posé porte
  un nombre ordinaire, visible et modifiable dans sa fenêtre ; des rangs gagnés ensuite n'y changent rien. Sur un effet rangé dans
  un objet, le champ de Foundry n'accepte qu'un nombre : la durée s'écrit dans le drapeau `apply` (`apply.duration`), qui l'emporte.
  `catalog.find` d'un objet de personnage rend la durée **déjà calculée** ; d'un objet sans personnage, telle qu'écrite.
- **`maintain`** : réutiliser l'action pendant que dure ce qu'elle a posé sur soi **ajoute la durée à la fin prévue**, rangs relus,
  au lieu de refaire l'effet. Le système fait payer l'usage comme d'habitude. Un effet posé hors de la rencontre en cours n'est
  pas compté sur elle : il est refait.
- **Le coût** : `maintain.cost` est celui du maintien. `catalog.find` le rend dans `cost` tant que l'effet dure. Un module qui
  compte les actions lit donc `cost` **au moment de l'usage** (`cosmere-rpg.preUseItem`), avant que la pose ne le change.
- **Règle `action.maintain`** : au tour où l'effet finit. En auto, la fenêtre du début du tour (§ 11) le propose, case décochée ;
  cocher puis valider utilise l'action elle-même. Non maintenu, l'effet finit à la validation. En manuel, une annonce `due` par
  action, `data: { item }`, et l'effet dure jusqu'à la fin de ce tour ; `rules.run` utilise l'action, chez qui clique. L'annonce
  `done` suit le maintien, demandé par la fenêtre ou par `rules.run`. Un usage refusé ou non payé ne maintient rien (`null`).
- **Un tour plus tôt dans le round que celui de la pose** (rapide au lieu de lent) : la fenêtre s'ouvre à ce tour. Refusé, l'effet
  dure encore jusqu'à sa phase (§ 3). Un boss décide à chacun de ses deux tours tant que l'effet n'est pas fini.
- **`removes[].by`** : ne retire que l'état posé par cette action, dite par son `system.id` ou l'empreinte de celui-ci. L'origine de
  l'effet fait foi. Un même état venu d'ailleurs reste.

### La chaîne, de l'usage à la fin

1. Le joueur utilise l'action ; le système fait sa carte et annonce l'usage (`cosmere-rpg.useItem`).
2. Le socle cherche ce que fait cet objet (`ces.catalog.find(item)`), dans cet ordre : ce qui est écrit sur l'objet
   (drapeau `action`, effets rangés dedans), le catalogue des modules, la liste intégrée, puis le texte de l'action
   derrière un réglage. Rien n'est parcouru d'avance et aucun objet n'est modifié.
3. Règle `action.use` : en auto le socle agit ; en manuel il annonce (`due`) et le module de cartes en fait un bouton.
4. Le socle pose les effets sur le personnage ou sur les cibles, avec l'action comme origine, et retire les conditions
   dites. Chaque effet porte sa durée et ses changements.
5. Annonce `stateChange` chez tous.
6. À la préparation de l'acteur, les changements de l'effet sont publiés dans ses données (§ 4).
7. À la fin dite par sa durée, le socle fait finir l'effet et l'annonce.

Ce qui reste du code : une blessure, ce que fait le retour à la vie, les dégâts d'Afflicted. Aucune action n'y est
reconnue par son identifiant : elle dit elle-même ce qu'elle propose (`offers`). « Soigner » n'en est pas : le socle laisse le système faire le jet, le MJ (ou le module de cartes) juge le
test et rend la santé (décision de l'humain, #12).

- `requires` refuse l'usage avec un avertissement, par `cosmere-rpg.preUseItem` ; `ces.usable(actor, item)` donne la
  même réponse sans utiliser l'action.
- La fiche d'objet (onglet des effets) montre ce que fait l'objet et d'où vient la règle ; le MJ, sur un objet
  modifiable, y écrit `requires`, `removes` et le drapeau `apply` sans JSON (#14). La fenêtre d'effet de Foundry, onglet
  des changements, fait de même pour les clés du § 3. Greffes du réglage `sheet`. Une règle héritée ne se complète pas :
  « Remplacer pour cet objet » la recopie d'abord (drapeau `action`, même vide, et effets rangés), « Revenir » la retire.
  Les effets recopiés portent un drapeau interne `copied`, qui peut changer sans préavis.
- Les formes à code du fork (`compute`, `regex`) n'entrent pas dans une entrée : ses 46 entrées intégrées ne s'en
  servent pas.

Précisions de l'implémentation du catalogue (#9) :

- `catalog.find` décrit, sans rien poser ni écrire ; `null` : rien de connu. Quand `from` vaut `item`, `applies` décrit les
  effets rangés dans l'objet : pour les poser, copier ces effets eux-mêmes, qui peuvent porter plus (une vitesse −5).
- `catalog.register` s'appelle dans `cosmere-enhanced-system.init`, chez chaque client. Une entrée mal écrite lève une erreur
  qui dit où, et rien de l'appel n'est inscrit. Pour un même identifiant, le dernier inscrit l'emporte ; `{}` dit « cette
  action ne fait rien » et coupe la liste intégrée et le texte (sauf `allowedWhile` et `offers`, à vider par `[]`).
- `texts` : SHA-256 de la description sans balises, espaces réduits, en minuscules ; 12 caractères au moins.
- Montant d'Afflicted : une formule peut citer `@…` ; `find` la calcule chez le personnage qui a l'objet.
- Exhausted à plusieurs niveaux : la même entrée, répétée.
- `movement` avec `distance: { feet: 0 }` et `ask` : le texte ne dit pas de montant, la demande part d'un champ vide.
- **Liste intégrée** (`src/catalog/builtin.ts`) : les déplacements du fork d'Advanced Encounters, et les états posés **à coup
  sûr**, à l'usage, à la touche, ou à la touche ou à l'effleurement. N'y sont pas : un état au choix, contre une dépense, après un test de la cible ou par
  l'attaque d'une autre action. Un état qui dure « jusqu'à la fin de la scène » finit à `sceneEnd`. Celui qui dure jusqu'à un geste n'a pas de
  `duration` : il se retire à la main.
- **Repli par le texte** : réglage `catalogText` (`off` par défaut, `on`), sous `action.use`. Il lit les textes anglais des
  actions. Afflicted se lit même quand il est au choix du lanceur, sans `value` si le montant ou le type manque : ce qui se
  lit (`formula` ou `damageType`) est alors dans `partialValue`, à proposer dans la saisie ; les
  autres états seulement dans une phrase sans condition ni choix. C'est une supposition : une règle `from: 'text'` est à
  proposer (`due`), jamais à appliquer seule, même en auto.

Précisions de l'implémentation des actions (#10) :

- Actions du socle (compendium `cosmere-enhanced-system.actions`) : `ces-stand-up`, `ces-regain-consciousness`,
  `ces-treat-medicine`, `ces-reinfuse` (§ 11 ; donnée seulement à qui a une surge ou une action qui infuse, et à qui en gagne une). Celles des surges sont à part (§ 11). Données avec « Basic Actions Pack » du système, ou à tous les personnages et adversaires par le MJ
  (proposé une fois, puis menu des réglages).
- En auto, ce qui suit la règle est joué (`done`), et le reste annoncé à part (`due`) : effets `on: 'hit'` ou `'graze'`, montant
  illisible, texte, et, sous le réglage `catalogApply` (`rule` par défaut, `announce`), les entrées du catalogue et de la
  liste intégrée, sauf *Brace*. En manuel, une seule annonce. `request.data` : `{ item, targets, only? }`.
- Un effet sans état compté en tours (le −5 de « Se relever ») n'est posé qu'en rencontre, et finit aussi avec elle.
- La fiche grise ce que `usable` refuse. Un `requires` non rempli refuse aussi l'usage ; une action qu'un état interdit
  (Unconscious) est grisée, mais le clic garde le comportement du système, sauf au réglage du monde « Refuser les actions
  interdites par un état » (`refuseForbidden`, coupé par défaut, #12) : l'usage est alors refusé avec un avertissement.
- « Soigner » : le rang de Médecine est exigé (`requires`) et le jet est celui du système ; la difficulté, le soin et le
  désavantage sur soi restent au module de cartes.
- `life.return` est proposée (`due`, même en auto) à l'usage de *Resuscitation*, ou de *Field Medicine* avec ce talent,
  sur une cible *Dead* : le test n'est pas jugé ici. Depuis #50, c'est leur entrée de la liste intégrée qui le dit
  (`offers`).

**Une action d'un livre qui porte déjà le bonus** (#57) : son entrée pose sur soi, à l'usage, Enhanced ou Diminished, et
un effet transféré rangé dans l'action ajoute exactement la même chose aux mêmes attributs (une macro du livre l'active et
le coupe tour à tour). Les états du socle le remplacent : le socle le suspend **en mémoire** (`effect.isSuppressed`, donc
`active` vaut `false`), sans rien écrire sur l'objet ni empêcher la macro.

- En auto (et `catalogApply` à `rule`) : toujours suspendu, y compris s'il était actif avant la mise à jour.
- En manuel : il agit comme sans le socle jusqu'à ce que la règle soit jouée (`rules.run`, le clic de la carte), puis il
  reste suspendu, même une fois les états finis. Si personne ne joue la règle, l'action garde la bascule du livre.
- Un usage de plus refait les états, avec leur durée comptée de nouveau ; la dépense reste celle du système.
- Rien à déclarer : cela se déduit de l'entrée, d'un module ou intégrée. Un effet qui donne autre chose, ou plus, agit
  toujours, comme ceux d'une action décrite sur l'objet lui-même.

### Braced

Braced garde l'identifiant `braced` et apparaît dans la palette du jeton, pour être posé à la main ; il
n'est pas déclaré comme condition complète du système (l'immunité n'y servirait à rien). Son effet porte lui-même
« désavantage à qui l'attaque », qui compte dès qu'une seule cible visée est Braced (`anyTarget`, § 4 ; définition 2 :
un Braced posé par une version d'avant ne compte, jusqu'à sa fin, que si toutes les cibles le sont). Ses fins restent celles d'aujourd'hui : déplacement, attaque, fin de la rencontre (règle `braced.end`). En V13 comme en
V14, le déplacement d'un jeton est suivi par qui l'a déplacé et l'attaque par qui utilise l'action.

### Postures : fin et prise

Règle `stance.combatEnd` : la rencontre supprimée, la posture de chaque combattant finit par le geste du système
(« End Stance »). Règle `action.use` : l'action contenue dans un talent de posture, quand le système ne change pas de
posture lui-même (elle n'a pas la modalité), la fait prendre.

Toujours sous `action.use` en automatique : le système n'active l'effet d'une posture que si son talent a la modalité.
Quand seule l'action contenue l'a (Vinestance, dans le paquet du système, et son +1 aux défenses), le socle active
l'effet du talent tant que la posture est tenue, en mémoire : rien n'est écrit sur le talent.

Sans l'objet qui la porte (le talent retiré), une posture ne compte plus : ni changement aux jets et aux coûts, ni
`ces.stance`. Cet objet a la modalité « stance » lui-même, ou seulement l'action qu'il contient (Vinestance, dans le paquet du
système). Retirer cet objet la fait aussi quitter (« End Stance ») par celui qui le retire, quel que soit le réglage
d'automatisation : le remettre ne la fait pas reprendre sans geste du joueur. Une posture restée notée d'une version
d'avant, elle, revient si l'on remet le talent sans l'avoir quittée.

### Positions

```ts
ces.positions.distance(tokenA, tokenB); // pieds, de bord à bord
ces.positions.enemiesWithin(token, 5); // ennemis à côté
```

La distance se compte comme un déplacement (diagonale = une case) : deux jetons qui se touchent sont à 5 pieds, une case
vide entre eux fait 10. L'altitude compte. `enemiesWithin` et `alliesWithin` rendent des UUID de jetons et ne voient ni
les jetons cachés ni les personnages morts ; ennemis et alliés se lisent dans la disposition (amical contre hostile).

### Postures

`ces.stance(actor)` rend le `system.id` de la posture que tient le système, ou `null` (aussi quand le personnage n'a plus
l'objet qui la porte). Ce qu'elle change est publié
comme le reste, sous l'identifiant `stance:<system.id>`, avec le talent pour source : un avantage sur une
compétence, un seuil d'opportunité abaissé ou un coût en focus réduit, selon la posture (`src/stances/definitions.ts`,
par empreinte). Un effet du talent qui porte lui-même ces changements l'emporte sur cette liste. Ce qui dépend d'une
attaque ou d'un tour (un surcoût pour l'attaquant, une action gratuite) n'y est pas : le module de cartes le calcule
avec `positions`.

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
| Réglage `cosmere-advanced-encounters.afflictedBossTurns`      | réglage `afflictedBossTurns` du socle                      |
| Réglage `cosmere-advanced-cards.afflictedButton`              | réglage `catalogText` du socle                             |
| Drapeau de jeton `cosmere-advanced-encounters.disorientedVision` | `cosmere-enhanced-system.disorientedVision`             |

- La migration est faite une fois, par le MJ actif, au premier lancement, puis à chaque version qui change le format
  (numéro de format dans un réglage du monde). Elle couvre les personnages, les jetons non liés, les objets du monde et
  les macros qui citent un ancien identifiant.
- Elle vit dans un seul fichier, seul endroit qui lit les données d'un autre module, comme la reprise des réglages.
- Les réglages d'un module d'origine sont repris au premier chargement où ce module est actif, même après le premier
  lancement du socle (réglage du monde `takenOver`, interne) : ce qu'il automatisait passe alors en auto. Un module
  jamais actif n'est jamais repris.
- Une étape qui échoue arrête la migration, avec une notification au MJ ; elle est retentée au chargement suivant, et
  chaque étape peut être rejouée sans rien doubler.
- Drapeau interne, qui peut changer sans préavis : `applied` sur un effet posé par une action (l'effet de l'action dont
  il est la copie), comme `surprisedAtTurnStart` sur un combattant (§ 5) et `replaced` sur un personnage (en manuel, les
  effets d'action que des états ont remplacés, § 7).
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

9. Le modèle : conditions et actions décrites en données sur les effets et les objets, le code réservé à la logique
   (« Oui, c'est globalement la bonne direction. »). Détail aux § 3 et § 7.
10. Pour le contenu qui existe déjà, le socle cherche la règle à l'usage, sans rien écrire sur les objets.

11. Braced : identifiant `braced`, dans la palette du jeton, sans être une condition complète du système ; il finit au
    déplacement, à l'attaque et à la fin de la rencontre (§ 7).
12. Le détail des § 3 et § 7, et l'ensemble : « 1. Oui 2. Ok 3. Go ».

13. Un geste se joue et s'annonce chez qui le fait, avec ou sans MJ ; le MJ actif garde le reste (2026-12-25, issue #39,
    § 6).
14. Trois champs de plus dans la description d'une action (2026-12-26, issue #50, § 7) : condition de la cible, action
    permise malgré un état, retour à la vie.
15. Durée tirée des rangs, maintien en réutilisant l'action, retrait de ce qu'une autre action a posé (2027-01-01, issue #55,
    § 7). La fin attend le tour du porteur, et la fenêtre du début du tour le propose avant toute fin.

## 11. Infusions

**Statut : format et API validés par l'humain le 2026-12-30 (issue #87, ses mots y sont cités). Le moteur (issue #88) et la
dépense au tour (issue #89) sont en place. Les zones (issue #96) et la tuile (issue #97) :
ajouts au format validés par l'humain le 2026-12-31.** Les types sont dans `src/api/types.ts`.

Vocabulaire : une **infusion** est l'effet durable créé par une surge ; l'**investiture infusée**, les points qu'elle
contient ; l'**auteur**, le Radiant qui l'a faite ; le **porteur**, le personnage ou l'objet sur lequel vit l'effet.

### Le format

Une infusion est toujours un effet actif, qui porte le drapeau `infusion` :

```ts
type Amount = number | { ranks: string }; // { ranks: 'grv' } : les rangs de cette compétence, lus au moment voulu

interface InfusionData {
  id: string; // identifiant stable : il suit l'effet quand l'objet change de main
  author: string; // UUID de l'auteur
  surge: string;
  target: 'self' | 'character' | 'item' | 'location';
  points: number | null; // null : sur soi, ou cible en plus (voir `parent`)
  upkeep: { every?: Amount; units?: 'rounds' | 'minutes'; free?: 'always' | 'held' | 'ask' };
  progress: number; // rounds déjà comptés vers le prochain point
  last: { combat: string | null; round: number | null; time: number | null } | null;
  parent?: string; // cible en plus : l'infusion d'origine
  location?: string; // le texte du lieu
  zone?: string; // Foundry 14 : UUID de la région qui dit où est le lieu (zone, ou repère d'une case)
  tile?: string; // UUID de la tuile qui montre l'infusion (illusion simple) ; jamais avec `zone`
  madeCarrier?: true; // son porteur a été créé pour elle : un objet, ou un personnage avec son jeton
  orphan?: { name: string; ranks: Record<string, number> };
}
```

- **Où vit l'effet** : sur la chose infusée si c'est un personnage ou un objet d'inventaire ; sinon (porte, mur, sol) sur
  l'auteur, avec `location`. Dans un objet, il est rangé **non transféré** : il n'agit pas sur qui porte l'objet, équipé ou
  non, et suit l'objet.
- **Les points sont la durée** : l'effet n'a pas de durée de Foundry. Une infusion sur soi n'a pas de points : elle puise
  dans l'investiture de l'auteur. Une cible en plus (`parent`) n'en a pas non plus, et finit avec l'infusion d'origine.
- **Une infusion partagée** (l'origine et ses cibles en plus) n'a qu'un compte de points, sur l'origine ; pour les lire depuis
  une cible en plus : `infusions.get(parent).points`.
  - Le nom de chaque effet les dit et les suit : `Voler [3]` chez tous.
  - `drain`, `reinfuse` et `recover` avec l'identifiant d'une cible en plus agissent sur l'origine, et `change` la décrit. À 0,
    tout finit. Les droits de `drain` se jugent sur la cible nommée.
  - **Retirer l'effet d'une cible ne libère qu'elle**, même celle qui porte les points (décision de l'humain, #86) : ils passent,
    avec la cadence en cours, à une cible en plus, qui devient l'origine des autres. De même quand son porteur est supprimé
    (personnage, jeton non lié, objet). L'annonce est `ended` avec `delta: 0` pour la cible libérée, puis `points` avec
    `delta: 0` pour celle qui reçoit : l'identifiant à suivre est désormais le sien.
  - `end` sur l'origine finit tout ; sur une cible en plus, elle seule. Une origine sur soi, sans points, finit tout aussi.
  - Le MJ actif fait le passage. Sans MJ, celui qui a fait le geste, et seulement vers un personnage qu'il possède.
  - Origine sur soi : pas de points, `drain` est refusé (`invalid`), et la description de l'effet dit qui l'entretient.
- **Le reste est natif** : l'action d'origine est `origin`, ce que l'infusion fait est dans les changements de l'effet.
- **Rien n'est copié de l'auteur** : ses rangs sont lus au moment voulu (`Amount`). `orphan` n'est écrit que s'il disparaît.
  `Amount` est aussi l'écriture prévue pour les durées tirées des rangs (#55).
- **Sur l'auteur**, deux drapeaux : `infusions`, de l'identifiant vers l'UUID de l'effet (des renvois, sans copie des
  points), et `pending`, ses poses en attente d'accord (`{ points, item }` par identifiant de demande).

**La cadence** (`upkeep`). Un point tous les `every` (1 par défaut), au début du tour de l'**auteur**, jamais de la
cible.

- `units: 'minutes'` : en rencontre, une minute compte 6 rounds (un round dure environ dix secondes).
- **Hors rencontre, rien ne se dépense** : le hors-combat sera pensé à part, pour tout le module (décision de l'humain).
- `free` : aucune dépense tant que l'auteur a 1 d'investiture, et : `always`, sans autre condition ; `held`, l'objet est
  tenu ou porté par l'auteur ; `ask`, une condition que le socle ne sait pas juger (la portée d'un lien de spren) : la
  dépense est alors proposée (`due`), jamais jouée d'office.
- **Pas de double débit** : dans une même rencontre, un tour de l'auteur ne compte que si son round est strictement
  supérieur à `last.round`. Ni un rechargement ni un retour en arrière ne débitent deux fois.

**Sur l'action**, dans le drapeau `action` et dans le catalogue (§ 7) :

```ts
infuses?: { surge: string; into: ('self' | 'character' | 'item' | 'location')[]; upkeep?: …; more?: TalentAmount; max?: TalentAmount;
  zone?: { feet?: number; scale?: number }; // Foundry 14 : l'action pose une zone (ci-dessous)
  tile?: { img?: string }; // l'action montre l'infusion par une tuile (ci-dessous)
  token?: { img?: string; solid?: string } } // l'action crée le jeton qui porte l'infusion (ci-dessous)
// TalentAmount : un Amount, ou { ranks: 'grv', talent: '…' }, des rangs qui ne comptent que pour qui a ce talent
```

`max` : les points au plus, à la pose. Sans le talent nommé : 1. Ce qui est payé en trop est rendu, et une notification le dit.

`recovers: true` : l'usage de l'action ouvre la fenêtre de reprise (ci-dessous).

```ts
infusionReach?: ({ feet: number } | { bond: number }) & { surges?: string[] }
```

`infusionReach`, sur un talent : d'où son possesseur réinfuse et reprend. `feet` est la portée, `bond` celle du lien de
spren ; `surges` la limite à ces surges. De plusieurs talents, le plus grand l'emporte. La liste intégrée le dit des
talents du Handbook qui portent toutes les surges à 20 pieds, ou le lien à 100. Une condition que le socle ne juge pas (une
surface continue à toucher) n'est pas vérifiée.

**Ce que changent les talents** (issue #95, ajouts acceptés par l'humain le 2026-12-30). Un talent se désigne par son `system.id`, ou
par l'empreinte de celui-ci.

- **Un effet selon un talent** : `talent` et `withoutTalent`, dans le drapeau `apply` d'un effet rangé ou dans une entrée
  `applies`. Il n'est posé que si qui utilise l'action a, ou n'a pas, ce talent. Vaut pour toute action, avec ou sans infusion.
- **La cadence** : sur le talent, `infusionUpkeep: { surges, into?, every?, free? }`, avec `every` ou `free`. Elle est lue à la
  pose, puis écrite dans l'infusion, où elle se voit et se modifie. La cadence la plus lente et la gratuité la plus large
  l'emportent (`always`, puis `held`, puis `ask`). `infusions.infuse` sans `upkeep` fait de même, d'après l'action `origin` ;
  avec `upkeep`, ce que dit l'appelant est gardé tel quel.
- `free: 'held'` vaut aussi pour une infusion sur soi : ce que l'auteur porte.

**Un soin** : le changement d'effet `flags.cosmere-enhanced-system.healing`, valeur `{ "formula": "…" }` (règle `infusion.heal`,
ci-dessous).

`more` : des cibles en plus, liées à la première. Ce que l'infusion fait à sa cible est un effet rangé dans l'action, avec
le drapeau `apply` et `on: 'infuse'` : posé avec l'infusion, fini avec elle. Sans lui, l'infusion est un effet nu au nom
de l'action.

### L'API

```ts
ces.infusions.by(author); // celles qu'il a faites, où qu'elles vivent
ces.infusions.on(carrier); // celles que porte un personnage ou un objet
ces.infusions.get(id);
ces.infusions.pending(author); // ses poses en attente d'accord

const posed = await ces.infusions.infuse(author, {
  surge: 'grv',
  points: 3,
  into: { create: { name: 'Botte du garde', on: guard } }, // ou un personnage, un objet, 'self', { location: 'la porte' },
  // { location: 'la porte', zone: region } : une région déjà placée (Foundry 14)
  // { token: { scene, x, y, size, name, img, like? } } : un jeton à créer pour la porter
  upkeep: { every: { ranks: 'grv' } },
  origin: item.uuid,
});
await ces.infusions.reinfuse(id, 2); // l'auteur paie de son investiture
await ces.infusions.drain(id, 1, { by: larkin }); // une créature retire des points ; à 0, l'infusion finit
await ces.infusions.recover(id, 1); // l'auteur reprend des points ; sans nombre, tous ; à 0, elle finit
await ces.infusions.move(id, other); // vers un autre porteur, points gardés
await ces.infusions.end(id); // arrêt, sans rien reprendre
await ces.infusions.refuse(request); // refuse une pose en attente et rend l'investiture

ces.infusions.range(id, 'reinfuse'); // { distance, blocked }, ou null
await ces.infusions.openReinfuse(id); // la fenêtre « Réinfuser », cette infusion choisie
await ces.infusions.openRecover(id); // la fenêtre « Reprendre » de cette infusion

Hooks.on('cosmere-enhanced-system.infusionChange', (change) => {
  // chez tous : change.change ('infused', 'points', 'moved', 'ended', 'refused'), before, after, delta, reason, user
});
```

- **`range(id, geste)`**, `geste` valant `reinfuse` ou `recover` : ce que les fenêtres affichent, sans rien écrire.
  `distance` est en pieds, de l'auteur (lu dans l'infusion) au porteur de l'infusion nommée ; `null` pour un lieu ou un jeton
  absent de la scène. `blocked` tient compte de la portée, des talents et des réglages `infusionsInReach` et
  `illusionRecovery` ; une distance inconnue ne bloque jamais.
  - **Infusion partagée** : l'identifiant d'une cible, origine comprise, vaut pour son porteur, comme le bouton de sa ligne sur
    la fiche et les fenêtres ouvertes avec cet identifiant. La fenêtre de l'action et celle du début du tour, qui n'ont qu'une
    ligne par infusion, prennent la cible la plus proche : qui veut la même chose interroge chaque cible (`parent`) et garde la
    meilleure.
  - **`null`** : identifiant inconnu, auteur disparu, ou infusion sans points (sur soi).
- **`openReinfuse(id)`** fait ce que fait le bouton « Réinfuser » de la fiche : la fenêtre liste les infusions de l'auteur,
  celle-ci choisie, puis utilise l'action. **`openRecover(id)`** ouvre la fenêtre de reprise de cette seule infusion. La
  promesse est résolue à la fermeture. Identifiant inconnu, infusion sans points ou auteur que l'appelant ne possède pas : une
  notification, et aucune fenêtre.
- **`drain`** ne crédite personne : `change.delta` dit les points réellement retirés, et l'appelant les rend à qui
  draine. Une créature ne draine que ce qu'elle peut garder (décision de l'humain, #89) : c'est l'appelant qui limite sa
  demande. Un larkin à 4 sur 5 devant une infusion de 2 points n'en retire qu'un ; plein, il ne draine pas.

  ```ts
  const { value, max } = larkin.system.resources.inv;
  const points = Math.min(2, max.value - value);
  const drained = points > 0 && (await ces.infusions.drain(id, points, { by: larkin }));
  if (drained?.ok) await larkin.update({ 'system.resources.inv.value': value - drained.change.delta });
  ```

- **`recover`** ne prend que ce que l'auteur peut recevoir ; le reste demeure dans l'infusion, qui continue (décision de
  l'humain, #89). Plein, il est refusé (`full`).
- **La fenêtre de reprise** s'ouvre à l'usage d'une action ou d'un talent `recovers`, par le bouton de la fiche, ou par
  `openRecover`. Un talent n'est pas une action pour le système, qui n'émet alors pas `cosmere-rpg.useItem` : le socle le voit à
  l'appel de `actor.useItem`. Elle liste les infusions
  de l'auteur qui ont des points, et combien en reprendre. Seule, une infusion est prise en entier par défaut ; à plusieurs, on
  choisit. Sans infusion, l'usage de l'action n'ouvre rien.
  - **Distance** : à côté de chaque infusion, celle de l'auteur au porteur (celui de l'objet, si elle est dans un objet), et
    si elle est hors de portée. Un lieu, ou un jeton absent de la scène : « distance inconnue ».
  - **Portée** : 5 pieds, sans l'allonge d'une arme ; pour une illusion (`ill`), celle du lien de spren, 30 pieds. Les talents la
    changent (`infusionReach`). Réglage `illusionRecovery` : reprendre une illusion suit le lien de spren (`bond`, par défaut)
    ou l'allonge comme les autres (`reach`) ; la réinfuser suit toujours le lien.
  - **Infusion partagée** : depuis le bouton d'une cible, la distance est celle de cette cible. Dans les fenêtres qui listent toutes les
    infusions, elle a une seule ligne, avec la cible la plus proche.
  - **Réinfuser de plus loin** : seulement en touchant de nouveau par une attaque (*Binding Strike*, *Binding Shot*), même une
    infusion d'Adhesion posée autrement (décision de l'humain du 2026-12-31). Le bouton est au module de cartes, qui appelle
    `infusions.reinfuse` : elle ne vérifie pas la portée. Sans attaque, la portée est la normale.
  - **Réglage `infusionsInReach`** (actif par défaut, décision de l'humain, #89) : hors de portée, une infusion se voit mais ne
    se reprend ni ne se réinfuse. Une distance inconnue ne bloque jamais. `recover` et `reinfuse`, par l'API, ne la vérifient pas.
- **Réinfuser est une action** (`ces-reinfuse`) : 1 action pour une infusion ; les illusions se réinfusent toutes par un seul usage,
  une action gratuite. Un suivi de combat la compte donc comme les autres. La fenêtre du début du tour, le bouton de la fiche et l'usage
  de l'action ouvrent la même fenêtre.
- **La fenêtre propose une seule infusion extérieure à la fois** (décision de l'humain du 2026-12-30, #105). Le socle n'interdit
  pas de la rouvrir plus tard dans le tour : une action chaque fois.
  - « Aucune » d'abord, puis une infusion par choix, marqué de la flèche d'une action (▶), avec son porteur, ses points et la
    distance : boutons radio jusqu'à 4, liste à partir de 5. Un seul champ de points, 1 par défaut.
  - Choix de départ : « Aucune » au début du tour ; celle du bouton de la fiche ; depuis l'action, la seule infusion à portée.
  - Les illusions sont à part, avec des points pour chacune, sous un seul ▷.
  - Au début du tour, ce qui finirait à la validation est marqué en jaune et le dit ; la marque suit la saisie.
  - Utilisée par la fiche ou un autre module, l'action ouvre d'abord la fenêtre : `cosmere-rpg.preUseItem` refuse ce premier
    usage, puis l'infusion choisie fait le sien, et les illusions un seul. `actor.useItem` rend donc `null` à qui l'a appelée.
  - Absente de la fiche, celle du compendium est utilisée à sa place, sans rien ajouter au personnage.
  - Un usage refusé (plus d'action, au réglage d'Advanced Encounters) ne réinfuse rien.
  - `infusions.reinfuse`, par l'API, n'utilise pas l'action : elle ne compte rien.
  - Portée et coût sont dans `src/infusions/terms.ts`.
- **Un objet créé** pour porter l'infusion est du type `loot` du système, et retiré à la fin de l'infusion.
- **La copie d'un objet infusé** (glisser d'une fiche à l'autre) garde l'infusion : le socle ne retire rien (décision de
  l'humain). Elle reçoit un nouvel identifiant, entre dans la liste de l'auteur avec les mêmes points, et se dépense pour
  son compte. Un échange qui supprime l'original (Item Piles) garde l'identifiant.

**Qui peut appeler quoi.** Sans droit sur le porteur, l'écriture est faite par le MJ actif, qui vérifie l'appelant :

| Geste                                            | Qui                                                      |
| ------------------------------------------------ | -------------------------------------------------------- |
| `infuse`, `reinfuse`, `recover`, `move`, `end`   | qui possède l'auteur, ou le MJ                           |
| `drain`                                          | qui possède `by` ou le porteur, ou le MJ                 |
| accepter, changer ou refuser une pose en attente | qui possède la cible, ou le MJ                           |

Sans MJ connecté : seulement sur ses propres personnages ; sinon l'écriture est refusée (`noGM`), avec la carte d'alerte
(§ 6).

### Les règles

Cinq règles, en manuel ou en auto comme les autres (§ 6) : `infusion.place`, la pose à l'usage d'une action ;
`infusion.upkeep`, la dépense au début du tour de l'auteur ; `infusion.heal`, le soin au début du tour du porteur ;
`infusion.zone`, ce que la zone d'une infusion fait à qui y entre (Foundry 14, ci-dessous) ; `infusion.broken`, la fin d'une
infusion dont le jeton créé tombe à 0 santé (ci-dessous).

- **Payer à la pose** : le système demande et retire l'investiture comme d'habitude ; les points infusés sont le montant
  validé dans sa fenêtre. **Si le test échoue ou si la pose est refusée, le socle rend l'investiture.**
- **Une action à test n'est jamais posée d'office**, même en auto : le socle ne juge pas le test. La pose est annoncée
  `due` ; qui juge le test l'accepte (`ces.rules.run(request)`) ou la refuse (`ces.infusions.refuse(request)`).
- **Sans test** : en auto, posée tout de suite. En manuel, sur ses propres personnages, de même ; sur le personnage d'un
  autre, elle attend l'accord de son propriétaire ou du MJ, qui peut changer la cible (`request.data.into`) ou refuser.
- **Une demande ne se règle qu'une fois** : elle laisse une trace sur l'auteur (`pending`), et porte son identifiant
  (`request.data.request`). Le MJ actif efface la trace, puis agit ; sans trace, la demande est déjà réglée et rien n'est
  fait. Les points posés ou rendus sont ceux de la trace, pas ceux de la carte. Une demande sans réponse ne se règle pas
  seule.

### Précisions de l'implémentation (#88)

Choisies sans l'humain, faciles à changer :

- **`infuse` ne retire rien à l'auteur** : à l'usage d'une action, le système a déjà pris l'investiture. `reinfuse` la prend,
  `recover` et `refuse` la rendent, sans dépasser le maximum (`recover` laisse alors le reste dans l'infusion).
- **Le nom de l'effet dit les points** (`Lier [3]`), pour qui n'a que Foundry ; il les suit tant que personne ne l'a changé.
  Le drapeau fait foi.
- **La fiche de l'auteur**, onglet des effets, liste ses infusions dès qu'il en a une : porteur, points, et deux boutons,
  réinfuser et reprendre. Chacun ouvre sa fenêtre (1 point par défaut pour réinfuser, cette infusion choisie ; tout pour
  reprendre). Réglage `sheet`.
- **La fiche de qui porte l'infusion** (décisions de l'humain du 2027-01-02, #139) : la liste d'effets du système, qui ne lit que les
  effets des objets, montre aussi ceux posés sur le personnage, avec ses gestes et sa recherche. Réglage `sheet`.
  - « Temporary » : une durée, ou de l'investiture, sur le personnage ou dans un objet. « Passive » : actif, ni l'un ni l'autre.
    « Inactive » : coupé, ou suspendu (la moins forte de deux infusions pour une même défense).
  - Sous le nom d'une infusion : surge, points et auteur ; sur soi, « entretenue par l'investiture du personnage ».
  - N'ont pas de ligne : un état simple, sans durée ni infusion (il est dans son panneau) ; l'infusion d'un lieu, qui vit sur
    l'auteur sans agir sur lui ; l'effet rangé dans une action, qui n'agit qu'une fois posé.
  - Le nom d'un PNJ auteur, et celui de son action, ne sont dits qu'à qui a au moins un droit limité sur lui. L'infusion d'un jeton
    créé n'est vue que de qui le possède.
  - `isTemporary` ne change pas : l'expiration des effets et les icônes des jetons en dépendent.
- **L'onglet « Infusion » de la fenêtre d'effet** (#140, `src/sheet/infusion-tab.ts`) : surge, auteur, porteur ou lieu, points, cadence,
  cibles en plus. Chaque ligne de la liste de l'auteur l'ouvre. Écriture au MJ seul. Réglage `sheet`.
  - **Corriger** : points et cadence, enregistrés avec la fenêtre. L'investiture de l'auteur ne bouge pas ; le nom suit les points.
    `infusionChange` : `points`, raison `manual`. La cadence seule ne s'annonce pas.
  - **0 point** : l'infusion finit (`ended`), sans rien rendre.
  - **Créer** : « En faire une infusion », sur un effet ordinaire d'un personnage ou d'un objet d'inventaire. L'effet garde ce qu'il
    fait, `transfer` compris, et part à la fin de l'infusion. Sur l'auteur lui-même : sur soi, sans points. Annonce `infused`.
  - **Depuis la fiche** (#147, `src/sheet/new-effect.ts`) : dans l'onglet des effets d'un personnage ou d'un adversaire, « Créer un
    effet » (MJ seul) pose un effet ordinaire et ouvre sa fenêtre.
  - **Une cible en plus** montre les points de l'infusion d'origine et l'ouvre ; rien ne s'y corrige.
  - **Une durée en plus des points** : en Foundry 14, l'infusion finit au premier des deux, et ses points sont perdus, sans passer à une
    cible en plus. Vaut aussi dans un objet. En Foundry 13, la durée de la fenêtre n'est qu'affichée.
  - **Un joueur** voit l'onglet s'il peut lire la fiche du porteur, sans champ ni bouton d'écriture, et sans le nom d'un auteur qu'il ne
    connaît pas.
  - **Sans ajout à l'API** : un module lit l'infusion par `get` et `on`. Un effet où une macro écrit un drapeau `infusion` complet
    entre de lui-même dans la liste de l'auteur, avec l'annonce `infused`.
- **Où va la pose** : au premier personnage visé si l'action peut infuser un personnage, les suivants étant les cibles en plus
  (`more`) ; sinon sur soi, si rien d'autre n'est possible ou si l'on s'est visé ; sinon la cible reste à dire, et la demande
  part sans `into`. `request.data` : `{ request, item, points, surge, into?, more, targets, test }`.
- **Rien de payé** : sans investiture dépensée, seule une infusion sur soi est posée ; un avertissement le dit.
- **Accepter ou refuser** : la cible jugée est celle de `request.data.into`. Sans elle, c'est au MJ. Une pose qui échoue une fois
  la trace effacée rend l'investiture.
- **Sans MJ connecté**, une pose sur le personnage d'un autre est refusée tout de suite : l'investiture revient, avec la
  carte d'alerte (§ 6).
- **`refused`** : `before` et `after` sont `null`, `delta` est négatif (les points rendus), `reason.item` est l'action.
- **Qui demande** : le MJ actif lit l'expéditeur dans l'événement de Foundry (`userQuery`), que le serveur remplit
  (`src/foundry/sender.ts`). Un identifiant écrit dans la demande ne compte pas ; sans expéditeur connu, elle est refusée.
- **Qui tient la suite** : le MJ actif, ou sans lui qui a fait le geste. Il tient la liste de l'auteur, finit les cibles en
  plus, donne son identifiant à une copie. Une infusion retirée à la main dans Foundry passe par là aussi.
- **Un objet supprimé** ne finit ses infusions qu'après 1,5 s : Item Piles supprime l'original avant de créer la copie, qui garde
  alors l'identifiant, sans annonce.
- **L'auteur supprimé** : ce qu'il a infusé ailleurs reste, avec `orphan` ; seul le MJ peut encore y toucher, sauf `drain`.
- **`move`** : une infusion sur soi, sans points, ne devient pas une infusion à points, ni l'inverse (`invalid`).
- **Ce que l'infusion fait** (`on: 'infuse'`) est réuni dans son unique effet, sur la cible : états et changements, sans durée.
  Retirer cet effet finit donc l'infusion. Une cible immunisée à l'un de ses états refuse la pose (`immune`).
  - **Dans un objet**, l'effet n'est pas transféré : ce qu'il change n'agit pas sur qui porte l'objet. Un état donné au porteur
    (la botte collée au sol) devra être un effet à part.
  - **Un lieu** : l'effet vit sur l'auteur, qui ne doit pas le subir ; il ne fait donc rien.
  - Un effet relié à une infusion n'en portera pas toujours les points (décision de l'humain du 2026-12-29, #86 : l'auteur
    d'une zone la porte, ceux qu'elle touche ont chacun leur effet).

### La dépense au tour (#89)

Règle `infusion.upkeep`, dans la file du MJ actif (§ 5), après les autres règles de l'étape.

- **Au début du tour de l'auteur**, chaque infusion compte un round. Le premier des deux tours d'un boss compte seul.
- **En auto, une fenêtre s'ouvre d'abord** (décisions de l'humain, #89), et la dépense part quand elle est validée. Deux sections :
  les infusions sur soi, une case « continuer » cochée par infusion (décochée, elle finit sans rien coûter) ; les autres, avec
  une infusion à prolonger et les illusions (ci-dessus). Ce qui est coché se paie d'abord : les points à remettre se limitent au reste.
  - Elle s'ouvre chez le joueur de l'auteur ; sans joueur connecté, chez le MJ actif. « Valider » fait
    ce qui est choisi, puis la dépense.
  - Seulement s'il y a un point à payer pour une infusion sur soi ou à dépenser sur une autre, 1 d'investiture, et un auteur ni
    mort ni Unconscious. Sinon la dépense est immédiate. Même quand tout est hors de portée : elle dit alors pourquoi rien ne
    se réinfuse (décision de l'humain, #89).
  - La file des tours ne l'attend pas : l'annonce `turnStart` peut donc partir avant la dépense. Sans réponse, elle se ferme à
    la fin du tour, et la dépense a lieu avant l'annonce `turnEnd`.
  - **« Décider plus tard »** (décisions de l'humain, #106), comme la croix ou Échap : ni dépense, ni fin, ni investiture prise. Une
    carte de chat, une seule par tour, nomme le personnage et les infusions ; son bouton rouvre la fenêtre, pour qui possède l'auteur
    et pour le MJ, aussi après un rechargement. Une seule fenêtre à la fois : ouverte chez quelqu'un de connecté, elle est refusée aux autres.
  - **Rien de décidé à la fin du tour** : la dépense a lieu sans réinfuser. Si cette fin n'est pas vue (MJ rechargé, système seul), au
    tour suivant ou à la fin du round. Rencontre finie : rien ne se dépense. La carte dit ce qui s'est passé, et son bouton est inactif.
  - **Effets à maintenir** (#55, § 7) : une section de plus, une case décochée par action dont l'effet finit ce tour-ci. Elle peut
    être seule : la fenêtre s'ouvre alors sans infusion ni investiture. Tout se décide avant toute fin et toute dépense : ce
    qui est coché est maintenu, le reste finit, puis les infusions dépensent. « Décider plus tard » suspend le tout.
  - La carte garde l'attente dans son drapeau `later`, interne : il peut changer sans préavis. Seule compte celle d'un MJ.
  - En manuel, aucune fenêtre : la dépense attend le clic.
- **À la fin du round**, celles d'un auteur qui n'y a pas eu de tour : mort, vaincu, passé, retiré du suivi, absent ou
  supprimé. Une infusion posée à N points dure donc toujours N rounds.
- **Quelle rencontre compte** : celle de l'auteur ; à défaut, celle qui la comptait déjà ; à défaut, celle du porteur. Si
  aucune ne convient, rien ne se dépense.
- **À la pose**, `last` note la rencontre et le dernier round à ne plus compter : le round en cours si l'auteur y a déjà
  commencé un tour (ou n'est pas dans la rencontre), sinon le précédent. Hors rencontre, `null`.
- **Sur soi** : 1 investiture de l'auteur par point ; elle finit quand il ne peut plus payer. Elle s'arrête sans rien coûter par
  `infusions.end`, ou par le bouton « Arrêter » de sa fiche.
- **Après Empowered** : l'investiture remise au maximum paie les infusions sur soi.
- **Un point au plus par round**, et une cadence d'au moins 1, même tirée de rangs nuls.
- **`progress` et `last`** ne s'écrivent à chaque round qu'en auto. En manuel, rien n'est écrit avant le clic : les rounds passés
  se lisent dans `last`, et une annonce n'est faite que quand un point est dû. Une annonce laissée de côté ne s'accumule pas.
- **`free: 'ask'`** : annoncée `due` à part, même en auto. Dès que l'auteur n'a plus d'investiture ou meurt, elle dépense comme
  les autres.
- **Mort de l'auteur** : ce qu'il maintenait gratuitement (`always`, ou `held` et tenu) finit aussitôt, en rencontre ou non.
- **`request.data`** : `{ round, infusions, ask?, death?, reported? }`. `infusions` liste les identifiants, `ask` dit que la gratuité est à
  juger, `death` que l'auteur vient de mourir. Une demande vaut pour toutes les infusions d'un auteur, sauf `ask`, une par
  infusion. Tout est relu au clic : un round déjà compté, un round à venir ou une rencontre finie ne paient rien (`null`).
  Une infusion finie depuis l’annonce est ignorée, les autres se dépensent ; un joueur qui cite celle d’un autre auteur est refusé.
- **`request.data.reported: true`** (#111, décision de l'humain) : présent sur l'annonce `done` quand une carte « Décider plus
  tard » du socle, toujours dans le journal, montre le résultat de cette dépense : validée depuis la carte, ou réglée à la fin du
  tour (ou au rattrapage), aussi après un rechargement du MJ. Un module de cartes n'en fait pas un second compte rendu.
  Absent quand la dépense est validée dans la fenêtre du début du tour, ou quand la carte n'a pas été postée ou a été
  supprimée.
- **`request.actor`** est l'auteur, ou le porteur quand l'auteur n'existe plus (le MJ seul peut alors jouer la demande).
- **Chaque point dépensé** s'annonce aussi par `infusionChange` (`points` ou `ended`), avec la raison `infusion.upkeep`.

### Le soin au tour du porteur (#95)

Règle `infusion.heal` : au début de chaque tour du porteur, après la dépense, un effet qui porte `healing` lance son soin, par
les cartes de jet et de dégâts du système. L'annulation est celle du système.

- **La formule** se lit au moment du soin, avec les données de l'**auteur** de l'infusion : `@skills.prg.mod`,
  `@scalar.power.prg.die`. Le dé est tiré des rangs même si l'auteur n'a pas le pouvoir (un adversaire). Auteur supprimé : ses
  rangs gardés servent aussi de modificateur. Un effet qui n'est pas une infusion se lit avec les données du porteur.
- **Une fois par tour** : le drapeau `healed` de l'effet note la rencontre, le round et la vitesse. Un retour en arrière ne soigne
  pas deux fois. Un boss est soigné à chacun de ses deux tours.
- Un mort n'est pas soigné. Hors rencontre, rien ne se passe.
- `request.data` : `{ effect, round, speed, boss }`.

### Les actions des surges (#95)

Les actions suivantes du compendium posent une infusion ; chacune porte ce qu'elle fait (`infuses`, effets rangés `on: 'infuse'`), à lire
et à changer sur l'objet.

| `system.id` | Surge | Ce que porte la cible | Test |
| --- | --- | --- | --- |
| `ces-gravitation-flight` | `grv` | vol de 25 pieds, 40 avec un talent ; un vol déjà meilleur reste | non |
| `ces-gravitation-lash-opponent` | `grv` | Restrained ; 1 point, ou les rangs avec un talent | oui |
| `ces-adhesion-full-lashing` | `adh` | Immobilized, ou Restrained avec un talent | oui |
| `ces-tension-rigid-clothing` | `tsn` | Slowed, désavantage aux tests de Strength et de Speed | oui |
| `ces-illumination-disguising-another` | `ill` | rien de chiffré ; dans un objet, la cadence longue du talent | non |
| `ces-illumination-simple-illusion` | `ill` | un lieu, montré par une tuile ; 1 point par 10 minutes | non |
| `ces-adhesion-adhesive-trap` | `adh` | un lieu, avec sa zone : Immobilized à qui entre, Restrained avec un talent | non |
| `ces-abrasion-reverse-abrasion` | `abr` | un lieu, avec sa zone ; aucun état | non |
| `ces-tension-surface-tension` | `tsn` | un lieu, avec une zone deux fois plus grande ; aucun état | non |

- **Ajoutées d'office** à qui a le pouvoir de la surge (`type: 'power'`, `system.id` de la surge), personnages déjà en jeu compris
  (décision de l'humain du 2026-12-30), et retirées avec lui. Un adversaire sans pouvoir les reçoit s'il a l'action du livre.
  Réglage du monde `surgeActions`, actif par défaut ; coupé, celles que le socle a données sont retirées, et le `infuses`
  d'une entrée de la liste intégrée est ignoré, avec ses `applies` `on: 'infuse'` (#113) : `catalog.find` ne le rend pas, et
  l'action du livre se joue comme sans le module. Ce qui est écrit sur l'objet et le catalogue des modules restent ; une
  infusion déjà posée continue.
- **Sur la fiche d'un personnage** (#141), chacune est dans la section de sa surge : le socle lui donne la relation « parent »
  du système vers le pouvoir (`system.relationships`), à celles déjà là aussi, une fois, sans les recréer. Retirée ensuite, elle
  n'est pas refaite. La fiche d'un adversaire n'a pas de section par surge.
- **« Réinfuser »** suit la surge : donnée à qui en gagne une (ou une action qui infuse), reprise à qui n'a plus ni l'une ni
  l'autre, si le socle l'a ajoutée et qu'elle n'a pas été modifiée.
- **Une action supprimée à la main ne revient pas**, sauf si la surge est perdue puis reprise. Drapeaux internes, qui peuvent
  changer sans préavis : `surge`, `granted` et `filed` sur l'action, `surgeActions` sur le personnage.
- **Les trois actions de zone** (#96) sont données à qui a le pouvoir **et** le talent du même nom. Le livre a une action pour
  le piège et pour l'abrasion inversée, mais elle ne dépense aucune investiture : reliée par la liste intégrée, elle ne poserait
  rien. Le sol glissant, lui, est l'action d'Abrasion du livre, reliée par la liste intégrée.
- **Le test** prend la compétence de la surge quand l'action arrive sur un personnage : elle n'existe qu'avec le Handbook, et le
  compendium ne la nomme pas.
- **Les actions du livre qui infusent déjà** (soigner, se déguiser, durcir une défense) sont dans la liste intégrée, sans double.
  Quand l'entrée ne dit pas ce que fait l'infusion, c'est l'effet coupé et transféré que l'action, ou le talent qui la contient,
  range déjà. Quand l'action ne demande pas d'investiture, son usage passe par une copie en mémoire qui en demande : le
  système ouvre sa fenêtre de dépense, et rien n'est écrit sur l'objet.
- **Sur soi**, seul 1 point se paie à la pose ; le reste est rendu. **Se viser avec d'autres** : on est une des cibles en plus.
- **Vol de groupe** en combat sans le talent qui le permet : un avertissement, sans blocage.

### Les actions générales des surges (#120)

Les actions du livre *Adhesion*, *Cohesion*, *Gravitation* et *Tension* infusent un **objet** ou un **lieu**
(`into: ['item', 'location']`), par la liste intégrée ; celle d'*Abrasion* le faisait déjà, et soi en plus. Aucune action nouvelle.

| Action | Surge | Infuse | Cadence |
| --- | --- | --- | --- |
| *Adhesion* | `adh` | un des deux objets collés, ou la surface | 1 point par round ; les rangs avec *Extended Adhesion* |
| *Cohesion* | `chs` | une pierre ou une portion de surface | 1 point par round |
| *Gravitation* | `grv` | un objet (un personnage a ses deux actions) | 1 point par round |
| *Tension* | `tsn` | un objet souple | 1 point par round ; les rangs avec *Extended Tension*, gratuit s'il est tenu |

- **Un lieu** désigne ce qui n'a pas de fiche : un sol, un mur, mais aussi une chose posée sur la scène. Son repère d'une case se
  place comme pour toute infusion de lieu (ci-dessous). *Adhesion* n'a qu'une infusion pour les deux choses qu'elle colle.
- **Jamais un personnage**, même visé : la cible reste à dire. La demande part sans `into`, avec les visés dans `targets`, et
  attend qu'un module de cartes, ou le MJ par `rules.run`, choisisse l'objet ou le lieu.
- **Sans module de cartes**, le jeu ne change pas : le système prend l'investiture comme avant, rien ne s'affiche. La demande
  reste en trace sur l'auteur (`infusions.pending`), sans effet, jusqu'à ce qu'on l'accepte ou la refuse
  (`infusions.refuse` rend l'investiture) ; elle ne finit pas seule.
- *Gravitation* chez les adversaires du World Guide qui les fait voler : même identifiant, reconnue à son texte, rien n'est infusé.
- *Progression: Plant Growth* fait pousser une plante d'un coup : rien à maintenir, pas d'infusion. *Illumination* crée un jeton (#98, ci-dessous).
- Réglage `surgeActions` coupé : aucune de ces actions n'infuse (#113).

### Les zones (#96, Foundry 14)

Une infusion posée sur un lieu peut dire où elle est sur la carte : une **région de scène** de Foundry 14, reliée dans les
deux sens (`InfusionData.zone` ; sur la région, le drapeau `infusion`, l'identifiant). L'une part avec l'autre. En Foundry 13
il n'y a pas de région : le lieu est dit par son texte, et rien de ce qui suit n'a lieu.

```ts
interface RegionFlags { infusion?: string; pending?: { request: string; author: string } } // sur la région
interface EffectFlags { from?: { infusion: string } } // sur l'effet donné à qui entre
// dans le drapeau `apply` d'un effet rangé, ou dans une entrée `applies`
on: 'enter'; // posé à qui entre dans la zone, jamais à l'auteur
test?: { skill: string; versus: string }; // posé seulement si ce test échoue
```

- **La région n'a aucun comportement à notre type** : le socle lit dans `updateToken` les régions où le jeton vient d'entrer
  (`_regions` contre `options._priorRegions`). Module coupé, la région reste valide.
- **Placer** : à l'usage d'une action dont `infuses` a `zone`, sans cible visée, le socle lance le placement de Foundry
  (`canvas.regions.placeRegion`). Un carré suit le curseur de l'auteur, un clic le pose, Échap y renonce : la demande part
  alors sans `into`, comme en Foundry 13. Il faut un jeton de l'auteur sur la scène affichée.
  - **Taille** : `zone.feet`, sinon ce que la surge touche aux rangs de l'auteur (2,5 / 5 / 10 / 15 / 20 pieds du rang 1 au
    rang 5), fois `zone.scale`. Le MJ retouche ensuite la région avec les outils de Foundry.
  - **Hauteur** : celle du jeton de l'auteur. Un jeton au-dessus (en vol) n'est pas dans la zone.
  - **Qui la voit** : tous, si l'auteur a un joueur propriétaire ; sinon le MJ seul (visibilité « Always for Gamemaster »),
    qui la montre avec les outils de Foundry. Jamais la case « Hidden », qui couperait la région.
  - Entre le clic et la pose, la région porte `pending`. Une pose refusée, ou jamais réglée, la retire.
- **Chez l'auteur**, l'effet de l'infusion se nomme `<action> (maintained) [points]` et ne lui fait rien. **Chez qui entre**,
  un effet à lui, copié de l'effet rangé (son nom est celui que voit la victime), sans durée ni points, avec `from` et
  l'action pour `origin`. Le retirer ne libère que son porteur ; la fin de l'infusion les retire tous.
- **Règle `infusion.zone`** : une demande par effet `on: 'enter'` de l'action, pour qui **entre**, et pour qui s'y trouve quand
  la zone apparaît ou quand le MJ la déplace ou l'agrandit. `request.actor` est qui entre ;
  `request.data` : `{ infusion, token, effect, test? }` (`effect` : le rang dans les `applies` de l'action).
  - Sans `test` : en auto l'effet est posé, et un déplacement en cours s'arrête au bord ; en manuel l'entrée est annoncée
    `due`.
  - Avec `test` : toujours annoncée `due`, même en auto, à **chaque** entrée. Qui juge le test lance
    `ces.rules.run(request)` s'il échoue. L'effet posé alors ne porte pas `from` : il ne finit pas avec la zone.
  - Jamais l'auteur, ni qui porte déjà l'effet de cette zone, ni un immunisé. Libéré, on traverse le reste de la zone sans
    être repris ; en sortir puis y rentrer reprend.
  - Qui peut la jouer : qui possède le personnage entré ou l'auteur, ou le MJ.
- **Le repère d'une case** : pour une chose fixée à la scène (porte, serrure). Sur la fiche de l'auteur, une infusion de lieu
  sans région a le bouton « Placer sur la carte » : la zone de son action si elle en a une, sinon une case. Par l'API :
  `ces.infusions.move(id, { location, zone: region })`.
- **Distances** (réinfuser, reprendre) : de l'auteur à la région. Sans région, « distance inconnue », comme avant.
- **Le ménage**, chez le MJ actif, sinon chez qui fait le geste, aussi à l'ouverture du monde : une région supprimée finit son
  infusion ; une infusion finie ou déplacée retire sa région et les effets `from` ; la copie d'une scène perd les régions
  copiées, qui désignent l'infusion de l'original. Un jeton non lié copié, seul ou avec sa scène, garde ce qu'il a infusé sur
  lui-même ou sur un lieu sous un nouvel identifiant, sans zone. Sans MJ, les effets laissés chez des personnages qu'on ne
  possède pas sont dits par la carte d'alerte (`orphans`, § 6).
- **Le bord de la zone** : Foundry ne coupe un déplacement au bord d'une région que si l'un de ses comportements écoute
  l'entrée ; sinon un jeton qui traverse la zone d'un trait n'y « entre » pas. Le MJ actif ajoute donc à la région d'une zone
  qui pose un effet un comportement **de Foundry** (`applyActiveEffect`, sans effet). Sans MJ connecté, la zone ne prend que
  qui s'y arrête.
- **Limite connue** : un rechargement de la page pendant le placement laisse la pose en attente (`pending` de l'auteur) ;
  elle se règle comme une demande sans cible.

Essayé au banc en Foundry 14, en MJ et en joueur (`tests/e2e/infusions-zones.spec.ts`) : un joueur place une région qu'il
possède et la met à jour, monde hors pause ; `_priorRegions` arrive bien dans `updateToken` ; `token.stopMovement()` arrête le
jeton juste passé le bord ; la zone d'un PNJ est invisible au joueur (`visible` faux sur son canevas) et active.

### L'illusion simple : une tuile (#97)

Un objet immobile et muet que les joueurs voient comme s'il faisait partie de la carte : une **tuile** de Foundry, en 13 et en 14.
L'infusion vit chez l'auteur (`target: 'location'`), et les deux se désignent : `InfusionData.tile`, et sur la tuile le drapeau
`infusion`. L'une part avec l'autre.

```ts
interface TileFlags { infusion?: string } // sur la tuile : l'identifiant de l'infusion
infuses: { surge: 'ill', into: ['location'], upkeep: { every: 10, units: 'minutes' }, tile: {} } // l'action du compendium
```

- **À l'usage**, l'infusion est posée aussitôt, avec le nom de l'action pour lieu. Une fenêtre demande ensuite l'image et la
  taille, puis l'image suit la souris : un clic la place, à la demi-case (Maj ignore la grille), Échap y renonce. `location`
  devient alors le nom de l'objet choisi. `infusionChange` (`infused`) part donc avant la tuile, dont l'arrivée n'est pas annoncée.
- **Images** : six objets du module, vus de dessus et sans fond ; `tile.img` en propose une autre d'abord. Qui a le droit de
  parcourir les fichiers peut prendre la sienne.
- **Taille** : largeur et hauteur, chacune au plus ce que la surge touche aux rangs de l'auteur. Le MJ retouche ensuite la tuile avec
  les outils de Foundry.
- **Qui la crée** : le client du MJ actif ; un joueur n'en a pas le droit. Sans MJ, l'infusion est posée sans image, avec la carte
  d'alerte (`placement`, § 6). Comme après Échap, le bouton « Placer sur la carte » de la fiche la montre ensuite.
- **Rien ne la trahit** : ni le nom de la tuile (celui du fichier, en Foundry 14), ni une icône. La tuile d'un auteur sans joueur
  propriétaire est visible de tous comme les autres, mais la carte de chat de l'action ne va qu'aux MJ. Les annonces, elles, partent chez
  tous les clients : un module qui en fait une carte doit la réserver au MJ.
- **Ce qu'une tuile ne fait pas** : elle n'arrête ni la vue, ni la lumière, ni les déplacements (au MJ d'ajouter un mur), et un
  joueur ne peut ni la sélectionner, ni la déplacer.
- **Distances** (réinfuser, reprendre) : de l'auteur à la tuile.
- **Le ménage**, comme pour une zone : tuile ou scène supprimée, l'infusion finit ; infusion finie, la tuile part ; la copie d'une
  tuile ou d'une scène perd la tuile copiée. Sans MJ, la tuile d'une infusion finie reste, une carte le dit (`orphans`), et le MJ
  la retire en revenant.

Essayé au banc en Foundry 13 et 14, en MJ et en joueur (`tests/e2e/infusions-tiles.spec.ts`, `no-gm.spec.ts`).

### Les jetons créés (#98)

Une illusion complexe, une illusion physique ou un objet animé est un **jeton**, en Foundry 13 et 14, qui porte l'infusion :
l'effet et les points sont sur le personnage du jeton (`target: 'character'`, `madeCarrier: true`), pas chez l'auteur. Format
validé par l'humain le 2026-12-31.

```ts
infuses: { surge, into: ['character'], more?, token: { img?: string; solid?: string } } // sur l'action
interface TokenSpot { scene: string; x: number; y: number; size: number; name: string; img: string; like?: Ref }
interface ActorFlags { infusion?: string } // sur le personnage créé : l'identifiant de l'infusion
```

| Action du livre | `infuses` | Santé et défenses |
| --- | --- | --- |
| *Illumination* | `ill`, `token: {}`, `more` avec *Multiplicative Lightweaving* | 0 |
| *Physical Illusion* | `ill`, `token: { solid: 'trs' }`, `more` de même | 5 × rangs, 10 + modificateur (Transformation) |
| *Fine Control* | `tsn`, `token: { solid: 'tsn' }` | 5 × rangs, 10 + modificateur (Tension) |

Reliées par la liste intégrée, sans action nouvelle ; réglage `surgeActions` coupé, elles se jouent comme sans le module.

- **À l'usage**, une fenêtre demande nom, image et taille (au plus celle de la surge aux rangs de l'auteur), remplis d'après le
  jeton visé : il n'est que le **modèle**, jamais infusé. Puis l'image suit la souris, un clic pose le jeton (sur les cases ; un
  petit, sur les demi-cases ; Maj ignore la grille). Avec l'image du modèle, le jeton en copie l'apparence (disposition, nom et
  barres affichés, cadrage, anneau, lumière, forme) ; avec une autre image, ou sans modèle, il n'en copie rien et prend la
  disposition du jeton de l'auteur.
- **Plusieurs** (`more`) : la fenêtre demande combien ; tous pareils, un clic chacun, Échap s'arrête à ceux déjà posés. Dans
  `request.data`, `into` est le premier et `more` les suivants, de la forme `{ token }`. Chacun a son personnage et son infusion
  (`parent`) ; un jeton en plus finit seul, **la fin du premier finit les autres**, quelle qu'en soit la cause.
- **Renoncer rend l'investiture** : fenêtre fermée ou Échap avant le premier jeton (`infusionChange`, `refused`). Sans MJ
  connecté de même, avec la carte d'alerte (`placement`).
- **Qui écrit** : le MJ actif crée et supprime ; un joueur n'en a pas le droit. Finir, drainer ou reprendre une telle infusion
  sans MJ est refusé (`noGM`) ; la réinfuser reste possible.
- **Le personnage** est un adversaire lié à son seul jeton, possédé par ceux qui possèdent l'auteur. Santé et défenses sont
  calculées une fois. Il n'entre dans aucune rencontre ; une attaque se lance depuis l'auteur. Le jeton ne donne pas la vue.
- **Règle `infusion.broken`** : un jeton créé passe de plus de 0 santé à 0 ; l'infusion finit, les points restants sont perdus.
  `request.actor` est le personnage du jeton, `request.data` vide. Toujours chez le MJ actif. `health.zero` ne le concerne pas.
- **Rien ne le trahit** : ni nom, ni texte flottant, ni fiche. L'icône de l'infusion se dessine sur le jeton chez le MJ et chez qui
  possède l'auteur seulement. La carte de chat de l'action d'un auteur sans joueur propriétaire ne va qu'aux MJ ; les
  annonces, elles, partent chez tous les clients : un module qui en fait une carte doit la réserver au MJ.
  - **Limite** : si le modèle montre ses barres à tous, l'illusion sans santé n'en a pas.
- **Gratuité** : *Endless Illusions* vaut `free: 'ask'`, demandée à chaque dépense, jamais mesurée.
- **Le ménage**, chez le MJ actif, aussi à l'ouverture du monde : jeton, scène, effet ou personnage supprimé, tout part
  ensemble. La copie d'un jeton (seul ou avec sa scène) ou du personnage est retirée ; 1,5 s sont laissées à un jeton qui passe
  sur une autre scène, où Foundry crée le nouveau avant de supprimer l'ancien.
- **Image d'un jeton** (essayé) : pendant l'animation d'un changement d'apparence, `token.texture.src` dit encore l'ancienne ; lire
  `_source`.

- **Passer un jeton créé sur une autre scène** : avec un passage de Foundry (région « Téléporter un jeton »), il garde son
  infusion. Copié puis collé ailleurs tant que l'original est là, c'est une copie, retirée ; l'original supprimé d'abord,
  l'infusion finit.

Essayé au banc en Foundry 13 et 14, en MJ et en joueur (`tests/e2e/infusions-tokens.spec.ts`, `no-gm.spec.ts` ; avec les
actions et les talents du Handbook, `infusions-book-tokens.spec.ts`).

### Une seule infusion par surge sur une défense (#95)

Deux infusions d'une même surge qui n'ajoutent qu'à la même défense ne se cumulent pas : seule la plus forte agit, l'autre est
suspendue en mémoire (`isSuppressed`, § 7), sans rien écrire. Elle reprend quand la plus forte finit.

### Ce que les essais ont montré

Essais joués par le banc, en MJ et en joueur, en Foundry 13 (système 3.2.1) et 14 (`tests/e2e/infusions.spec.ts`). Comme
ceux du § 1, ils ne touchent pas au socle : ils disent ce que Foundry, le système et Item Piles font.

#### Payer à la pose

| Question                                         | Résultat, identique en Foundry 13 et 14                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Couper la dépense dans `cosmere-rpg.preUseItem`  | Non : les options reçues sont une copie ; `shouldConsume: false` écrit là ne change rien   |
| Quand l'investiture part                         | Après le jet et la carte, sans attendre : à l'annonce `cosmere-rpg.useItem` elle est encore entière |
| Connaître le montant choisi                      | `options.consumeResponse` de `cosmere-rpg.useItem` : la ressource et le montant validé dans la fenêtre de dépense |
| Rendre après un test raté                        | Possible : attendre la mise à jour de la dépense (`updateActor`), puis rendre le montant   |
| Annuler puis relancer avec `shouldConsume: false` | Marche : le jet et la carte se font, rien n'est dépensé. Mais la fenêtre de dépense ne se montre plus (donc plus de montant choisi), `preUseItem` part deux fois pour les autres modules, et qui attendait le résultat du premier appel reçoit `null` |

Lu dans le système (3.2.1), sans essai : le système ne juge pas le test, rien ne dit s'il est réussi.

#### Lire une infusion que l'on ne possède pas

Un joueur sans aucun droit sur un adversaire lit les drapeaux d'un effet posé sur lui, par son UUID (`fromUuidSync` et
`fromUuid`) : acteur du monde, jeton non lié de la scène active, jeton non lié d'une scène que personne n'a ouverte. Un
changement fait par le MJ lui arrive, avec `updateActiveEffect`, dans les trois cas. L'UUID d'un effet de jeton non lié a
la même forme dans les deux générations : `Scene.….Token.….Actor.….ActiveEffect.…`.

#### Un objet qui change de main

| Geste                                              | Résultat, identique en Foundry 13 et 14                                                 |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Glisser l'objet d'une fiche à une autre            | Une **copie** : l'original reste, inchangé. La copie a les mêmes effets, au même identifiant d'effet, avec leurs drapeaux et leur origine ; seul l'UUID change |
| Échange par Item Piles (3.3.4, `transferItems`)    | L'original est supprimé ; la copie a les mêmes effets, identifiants et drapeaux         |
| Item Piles, la cible a déjà un objet de même nom   | Rien ne s'empile (arme, butin) : la copie reste à part, avec ses effets. Non essayé avec une configuration d'Item Piles propre au système |

Deux effets portent donc la même infusion après un simple glisser : d'où le nouvel identifiant donné à la copie.

#### Un effet d'objet et l'équipement

- Un effet transféré agit sur le porteur que l'objet soit équipé ou non : le système ne suspend rien.
- Un effet rangé dans l'objet sans être transféré (`transfer: false`) n'agit jamais sur le porteur ; il reste lisible par
  tous, et suit l'objet comme les autres.
- Suspendre un effet transféré sans rien écrire est possible (`isSuppressed`, déjà employé au § 7).
