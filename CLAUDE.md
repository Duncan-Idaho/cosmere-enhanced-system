# Cosmere Enhanced System

Module Foundry VTT `cosmere-enhanced-system` : le socle de règles partagé par les modules Cosmere de l'humain. Le suivi
du travail est dans les issues GitHub.

@.claude/contract.md

## Décisions de l'humain (2026-12-24)

- **Un seul module**, que `cosmere-advanced-cards`, le fork `cosmere-advanced-encounters` et `cosmere-encounter-hud`
  exigeront dans leur prochaine version majeure.
- **Tout le périmètre dans le premier jalon** : états, déclencheurs (tour, repos, santé à 0, blessures, postures) et
  catalogue de ce que font les actions et les talents.
- **Versions stables tout de suite**, sans pré-version.
- Le MJ choisit son niveau d'automatisation ; qui ne veut rien ne doit voir aucun changement au jeu.
- Compatible Foundry 13 et 14.
- **Manuel ou auto** : en manuel sans module de cartes, c'est l'expérience d'origine ; en manuel avec
  `cosmere-advanced-cards`, des cartes à boutons déclenchent les règles ; en auto, le socle agit sans clic et les cartes
  apportent la visibilité ou l'annulation.
- **Ce qu'un personnage fait est une action**, pas une fonction de l'API : « Se relever », « Reprendre conscience »,
  « Soigner (Médecine) ». Toute interface qui sait utiliser une action du système la déclenche sans connaître le socle,
  et le suivi de combat la compte comme les autres. L'API garde ce qui n'est pas un geste du personnage : poser ou
  retirer un état, signaler un tour, les gestes du MJ. Ces actions vivent ici, dans des packs d'actions :
  ceux du socle, ou ceux du système étendus.
- Lire le texte d'un pouvoir pour y trouver un état est un **repli** du catalogue, derrière un réglage.

## Principe

**Le socle dit la règle et fait vivre l'état ; chaque module applique chez lui ce que ça change.**

- **Interface de données, pas interface de jeu.** Le socle étend la fiche du système pour voir et saisir ce qu'il
  définit : fenêtre des états à valeur (Afflicted, Enhanced, Diminished, Depleted) au clic sur un état, actions
  indisponibles grisées, bouton du jet de blessure de Shardblade. Sans cela, il n'aurait pas les bonnes données pour
  calculer. Ces greffes se coupent par un réglage, vivent dans leur dossier, et une erreur chez elles n'arrête aucune
  règle. Il n'a **aucune carte de chat** et ne touche pas aux fenêtres de jet : cartes, boutons qui automatisent et
  aide au jet sont l'expérience de jeu, affaire d'un module de cartes. Il **annonce** aux modules ce qui arrive et
  ce qu'il a fait, avec de quoi l'annuler ; un module de cartes en fait une carte. Sans ce module, une automatisation ne
  se voit que par Foundry et le système : texte flottant d'un état sur le jeton, carte de dégâts du système, jets.
- Il ne dépend que du système. Les autres modules l'appellent ; lui ne lit ni leurs drapeaux ni leur API. Seule
  exception, isolée dans un fichier : reprendre une fois leurs anciens réglages, au premier lancement.
- **Sans repli** : les versions des autres modules qui exigent le socle n'ont plus les règles déplacées, et le socle ne
  cohabite pas avec leurs versions d'avant (les mêmes règles s'appliqueraient deux fois).
- **Les données du système d'abord** : quand le système a un champ qui dit exactement la chose, le socle le lit et
  l'écrit, de préférence par un effet (son changement part avec lui), plutôt que d'exposer une valeur à lui. Une API ne
  sert que pour ce que le système ne sait pas porter. Jamais d'approximation écrite dans un champ du système.
- **Où ranger une donnée** (proposé, à valider avec l'API) : un **état** qui doit durer et se voir chez tous les joueurs
  est une donnée du document le plus précis (effet, puis objet, combattant, acteur) : champ du système s'il existe,
  sinon drapeau du module, documenté et public au même titre que l'API. Jamais sous `system.` : ce schéma est au système.
  Une valeur **calculée** (vitesse nette, actions perdues, ce qui joue sur un jet) n'est jamais stockée : elle se demande.
  Un **événement** est une annonce ; une **écriture soumise à des droits** est une fonction.
- **Visible sans autre module** (proposé, à valider avec l'API) : ce qu'un effet doit porter va d'abord dans ses champs
  natifs, que la fenêtre d'effet de Foundry montre et laisse modifier : origine (la source), durée, nom (la valeur entre
  crochets), description (la fin en clair), changements. Un drapeau ne sert qu'à ce qu'aucun champ ne sait dire. Chaque
  drapeau calculé porte sa source et un libellé, pour qu'une interface puisse l'afficher tel quel.
- **Jets et coûts en focus** (proposé, à valider avec l'API) : toute la règle est ici, publiée comme une **donnée du
  personnage**, recalculée en mémoire à chaque préparation et jamais enregistrée : ce qui joue sur ses jets par défaut
  (avantage, désavantage, pénalité, seuil, par compétence ou pour tous), ce qu'il donne à qui l'attaque (cible Prone,
  Braced), ce qui change ses coûts, chaque entrée avec sa source. Un effet d'objet peut y contribuer par un simple
  changement d'effet, sans code. Le socle ne touche pas à la fenêtre de jet : un module d'interface lit cette donnée et
  fait tout le reste (appliquer, expliquer, suivre les clics).
- La **position des jetons** (portée, ennemis à côté) se lit ici.
- En **manuel**, une règle ne s'applique que si quelqu'un la déclenche : par une carte, pour celles qui en ont une dans
  le module de cartes (santé à 0, blessure, reprendre conscience), sinon à la main. L'**annulation** n'est offerte que
  quand elle est simple (remettre un état retiré) ; les dégâts ont celle du système.
- Si appliquer une règle aux jets devient nécessaire sans module de cartes, cette application viendra ici : la donnée
  y est déjà.
- Chaque règle est en manuel ou en auto ; un choix général les règle toutes, puis chacune se change. Par règle, parce
  que les modules d'origine en automatisent déjà certaines et pas d'autres. Proposé, à valider avec l'API.
- **V13** : seules les fins d'état déjà automatisées par ces modules y sont reprises, sans changer le jeu. **V14** : les
  durées passent par les champs natifs de l'effet (`duration`, `start`) ; leur ajout à la table est un travail à part.
- Un effet se lit par ses données ; le montant écrit dans son nom (`Afflicted [1d4 vital]`) n'est qu'un repli, pour les
  effets écrits à la main.
- Même traitement quelle que soit la source : un état agit pareil, posé sur le personnage ou venu d'un objet. Seule sa
  fin dépend de la source, et le socle ne supprime jamais l'effet d'un objet.
- Les écritures automatiques sont faites par un seul client, le MJ actif.

## Versions visées

| Dépendance | Version | Source |
| --- | --- | --- |
| Foundry VTT | 13.351 et 14.371 | code non public : pas de lien |
| Système `cosmere-rpg` | 3.1.2 (minimum déclaré 3.0.0) | `the-metalworks/cosmere-rpg`, tag `release-3.1.2` |

Lire le code d'une dépendance à son tag (clone en lecture seule hors du dépôt), jamais sa branche principale. Ces
versions sont tenues à jour par des issues de ce dépôt quand elles changent.

## Ce qu'il faut savoir

Lu dans le code, sauf « essayé ». Système : `the-metalworks/cosmere-rpg`, tag `release-3.1.2`.

- **États** : le système en déclare 22 (`src/system/config.ts`), les affiche et refuse la pose à un immunisé
  (`toggleStatusEffect`, `src/system/documents/actor.ts`). Aucune règle, durée ni fin ; Exhausted ne change aucun jet.
- **Packs d'actions** : ceux du système sont des actions qui donnent leur contenu quand on les glisse sur un personnage
  (règle `add-to-actor` → `grant-items`, `src/packs/actions/basic-actions-pack.json`), puis se retirent. Un compendium du
  système ne se modifie pas : « étendre » veut dire ajouter nos actions quand son pack est glissé.
- **Fiche** : elle liste toutes les actions que l'acteur possède, sans condition d'affichage
  (`src/system/applications/actor/components/actions-list.ts`) ; `cosmere-rpg.preUseItem` peut refuser un usage.
- **Vitesse** : `system.movement.<mode>.rate` a `derived` (tiré de Speed, calculé **après** les effets), `override`,
  `useOverride` et `bonus` ; sa valeur est la base plus le bonus (`src/system/data/fields/derived-value-field.ts`,
  `prepareDerivedData` de `src/system/documents/actor.ts`). Un effet peut donc ajouter ou retirer des pieds (−5 après
  s'être relevé), mais ni diviser par deux ni forcer 0 : le bonus s'ajoute aussi à un `override`.
- **Créer un effet à un seul état** : donner un `_id`, sinon la création échoue (`src/system/documents/active-effect.ts`).
- **Changement d'effet vers un drapeau** (essayé, V13 et V14) : il s'applique en mémoire (ajouter des nombres ou des
  listes JSON, remplacer par un texte ou du JSON), chez le MJ comme chez le joueur, aussi depuis l'effet d'un objet, et
  rien n'est enregistré. En V14 un changement est `{ key, value, type, phase }` ; la forme `mode` est convertie à la
  création.
- **Règles d'objet** : le système a un moteur événement → action (`src/system/hooks/item-event-system/`), sans événement
  de tour. Un module peut en ajouter (`src/system/api/item.ts`), mais le type est une liste de choix : une fois ce
  module coupé, l'objet qui porte une règle à son type (action ou événement) est invalide et disparaît de la fiche,
  données gardées (essayé, V13 et V14). D'où un catalogue dans le module, jamais de règle à notre type dans un objet.
- **Repos** : hook `cosmere-rpg.rest` (acteur, `short` ou `long`), chez le seul client qui repose l'acteur, jamais si le
  dialogue est annulé. Le repos long laisse Exhausted inchangé (« TODO » du système).
- **Tours** : sans Advanced Encounters, qui a joué est dans les drapeaux du combattant et Foundry n'a pas de tour courant.
  Avec lui, `turn` vaut `null` entre deux tours, `combatTurnChange` annonce chaque changement et les hooks de round du
  système ne partent plus. Un boss y a deux combattants liés. Séquences relevées, identiques en V13 et V14 :
  `docs/api.md`, § 1. Système seul : prendre son tour n'écrit que `flags.cosmere-rpg.activated`, rien ne dit la fin d'un
  tour, et les deux tours d'un boss ne se distinguent pas. Chez le MJ actif `combatTurnChange` suit `updateCombat` ;
  chez les autres il le précède. Une rencontre supprimée pendant un tour n'annonce aucune fin de tour.
- **`combatStart`** ne part que chez le client qui lance la rencontre, et Advanced Encounters calcule les actions avant de
  l'émettre : un état posé à ce moment arrive trop tard pour lui.
- **V14, durées** (essayé) : `turnEnd` et `turnStart` n'atteignent pas les effets avec Advanced Encounters tant qu'il ne
  les annonce pas lui-même au registre ; une fois annoncés, les durées natives expirent au bon moment. `start.combatant`
  est le combattant dont c'est le tour à la pose, vide entre deux tours (l'effet n'expire alors jamais) : l'écrire.
  À l'expiration, Foundry garde l'effet, marqué et sans action ; `CONFIG.ActiveEffect.expiryAction` est global, ne pas
  le changer.
- **Durées en rounds** : la règle les finit au début de la même phase du round suivant (PJ rapides, PNJ rapides, PJ
  lents, PNJ lents). Foundry n'a pas cet événement ; `CONFIG.ActiveEffect.expiryEvents` permet de l'ajouter en V14.

## Contenu sous licence

Ce dépôt est public et MIT : ni texte, ni image, ni capture des livres ou des modules payants. Une action d'un livre se
désigne dans le catalogue par l'empreinte de son identifiant, comme le fait déjà le fork d'Advanced Encounters. Les bancs
se servent d'objets fictifs.

## Connaissances nouvelles

Ce qui servirait au-delà de ce module (Foundry, système, modules tiers) s'écrit dans une section « Pour le pilote » de
l'état de l'issue en cours, ou d'une issue en `Backlog`.

## Développement

```
npm ci
npm run build      # le module, dans dist/
npm run typecheck
npm run lint       # npm run format pour corriger
npm test
npm run test:e2e                      # banc dans Foundry 13, sur le poste seulement
E2E_GENERATION=14 npm run test:e2e    # la même suite dans Foundry 14
```

- Vite, une entrée (`src/main.ts`) ; `dist/` est le dossier du module.
- Tests Vitest dans `tests/**/*.test.ts` ; `tests/build.test.ts` construit le module et le charge avec une doublure.
- Textes dans `lang/en.json` et `lang/fr.json`, mêmes clés, sous `CES`.
- Les règles sont des données et des fonctions pures, testées sans Foundry ; la lecture et l'écriture des documents sont à
  part.
- Un essai en jeu fait le geste réel (souris, dialogues), en MJ **et** en joueur.

## Bancs

- `tests/e2e/kit/` est une copie du kit de banc (version dans `VERSION`, guide dans `BANCS.md`), comme
  `tests/e2e/bench-module/repos.mjs` : ne pas les modifier, un écart se signale dans « Pour le pilote ».
- Le service de bancs du poste lance Foundry ; seul `FOUNDRY_BANCS_JETON` est requis, jamais dans le dépôt. Sans lui :
  « banc en jeu non disponible », sans repli. Le banc n'est pas dans la CI.
- `bench-module/` (`ces-banc`, toujours actif) attend le repos de la page et, après chaque essai, rend au monde l'état
  préparé par `seed.ts` : un essai ne restaure rien lui-même.
- Un essai utilise `gm` et `player` (`fixtures.ts`), qui échouent sur une erreur de console venue du module. Pour « rien ne
  se passe » : `settled` (`foundry.ts`), jamais d'attente fixe.
- L'étiquette `@encounters` joue un essai avec la dernière release du fork d'Advanced Encounters, téléchargée dans `.cache/`
  et vérifiée (`E2E_ENCOUNTERS_MODULE=<dossier>` ou `upstream` pour une autre) ; sans étiquette, le module est seul.
- L'étiquette `@rule` active `rule-module/` (`ces-banc-regle`), qui enregistre un type d'action et un type d'événement de
  règle d'objet.
- `dependencies.spec.ts` ne touche pas au module : il vérifie ce que Foundry, le système et Advanced Encounters font et
  sur quoi l'API est bâtie. Un échec y annonce un changement d'une dépendance.
- Deux générations : construire une fois, puis `npx playwright test --output test-results/v13` et `v14`, **l'une après
  l'autre** tant que `.cache/` n'a pas la release d'Advanced Encounters (les deux téléchargements se gênent).
