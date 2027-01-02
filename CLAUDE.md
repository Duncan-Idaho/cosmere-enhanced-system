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
- **Durées des états en Foundry 14** : dans ce module, en deuxième jalon, après la 1.0.0 ; pas de module séparé. Le format
  des données leur laisse la place dès le premier jalon.
- **Ajout des actions du pack** aux personnages et adversaires du monde : proposé au MJ, qui le lance lui-même ; rien n'est
  ajouté sans son accord. Exception (2026-12-30, #95) : les actions d'une surge sont ajoutées d'office à qui l'a, personnages
  déjà en jeu compris (`src/foundry/surge-actions.ts`, réglage `surgeActions`).
- **Pas d'action nouvelle** quand le livre en a déjà une : la relier par la liste intégrée. En créer une est un dernier recours,
  pour un effet radicalement différent (2026-12-30, #95).
- **Réinfuser au-delà de la portée normale** (2026-12-31, #95) : seulement en touchant de nouveau avec *Binding Shot* ou *Binding
  Strike*, derrière un réglage. Le bouton est au module de cartes.
- **Zones d'infusion** (2026-12-31, #96) : en Foundry 14 seulement. À l'usage de l'action, le socle lance le placement de Foundry
  et l'auteur pose la zone à la souris : un geste d'interface de plus, accepté. Carré à la taille de la surge ; zone d'un PNJ
  visible du MJ seul. Format : `docs/api.md`, § 11.
- **Illusion simple** (2026-12-31, #97) : une tuile, en Foundry 13 et 14. À l'usage, le socle ouvre une fenêtre (image, taille),
  puis l'auteur place l'image à la souris : gestes d'interface acceptés. La tuile d'un PNJ est visible des joueurs ; l'infusion et la
  carte de l'action ne vont qu'au MJ. Elle n'arrête ni la vue ni les déplacements. Format : `docs/api.md`, § 11.
- **Jetons créés** (2026-12-31, #98) : une illusion complexe ou un objet animé est un jeton, avec un personnage à lui, qui porte
  l'infusion et part avec elle. Renoncer au placement rend l'investiture. L'icône de l'infusion n'est vue que du MJ et de qui possède
  l'auteur. La fin du premier jeton finit les autres. Avec une autre image que
  celle de la cible, le jeton n'en copie rien ; sans copie, il a la disposition de l'auteur (2027-01-01, #132). Format :
  `docs/api.md`, § 11.
- **Durée tirée des rangs et maintien** (2027-01-01, #55) : `{ ranks: 'fer' }`, lu à la pose ; réutiliser l'action ajoute la durée.
  L'effet attend le tour de son porteur : la fenêtre des infusions propose de maintenir, case décochée, avant toute fin et toute
  dépense. L'action contraire le finit (`removes[].by`). Format : `docs/api.md`, § 7. Formule en texte partout : #137.
- **Effets portés, sur la fiche** (2027-01-02, #139) : la liste d'effets du système est complétée (`src/sheet/effects-list.ts`), pas de
  section à part. « Temporary » = une durée, ou de l'investiture ; sur la fiche seulement, `isTemporary` ne change pas. L'effet reste
  l'infusion : pas d'objet « Effects Container ». Format : `docs/api.md`, § 11.
- **Onglet « Infusion »** (2027-01-02, #140) : dans la fenêtre d'effet, le MJ corrige points et cadence, ou fait d'un effet ordinaire une
  infusion ; l'investiture de l'auteur ne bouge pas. Retenu par défaut, pas choisi par l'humain : 0 point finit
  l'infusion, et en V14 une durée Foundry aussi (`src/foundry/expiry.ts`). Détail : `docs/api.md`, § 11.
- **Reprendre conscience** : en plus de l'action, un rappel de fin de tour, carte du module de cartes. Ici, la fin de tour
  d'un personnage inconscient est seulement annoncée.
- **Fin de scène** : un bouton du MJ lève Empowered, et les effets dont la durée est la scène, dès le premier jalon.
  Determined et Focused ne sont pas liés à la scène (décision de l'humain du 2026-12-25).
- **Sans MJ, rien ne se perd en silence** (2026-12-30, #89) : quand l'absence de MJ fait refuser un geste ou laisse un mauvais
  état (investiture perdue, effet orphelin), une carte alerte les joueurs, pour qu'ils puissent régler le problème ensemble.
  Vaut pour tout code nouveau : le socle poste la carte lui-même, par `alertNoGM` (`src/foundry/no-gm.ts`), chez le seul client à
  qui la perte arrive (#103).

## Principe

**Le socle dit la règle et fait vivre l'état ; chaque module applique chez lui ce que ça change.**

- **Interface de données, pas interface de jeu.** Le socle étend la fiche du système pour voir et saisir ce qu'il
  définit : fenêtre des états à valeur (Afflicted, Enhanced, Diminished, Depleted) au clic sur un état, actions
  indisponibles grisées, bouton du jet de blessure de Shardblade, et ce que le socle fait d'un objet ou d'un effet, sur
  leur fenêtre (#14 ; écriture au MJ seul). Sans cela, il n'aurait pas les bonnes données pour
  calculer. Ces greffes se coupent par un réglage, vivent dans leur dossier, et une erreur chez elles n'arrête aucune
  règle. Il n'a **pas de carte de chat**, sauf deux (ci-dessous), et ne touche pas aux fenêtres de jet : cartes, boutons qui automatisent et
  aide au jet sont l'expérience de jeu, affaire d'un module de cartes. Deux exceptions voulues par l'humain (#89) : en auto,
  la fenêtre qui, au début du tour et avant la dépense, propose de poursuivre, de réinfuser ou de maintenir ; et la fenêtre de reprise, à l'usage d'une action
  qui reprend des infusions. Deux cartes de chat seulement (décisions de l'humain du 2026-12-30, `src/foundry/infusions/later.ts`), pour
  rester jouable sans module de cartes : « Décider plus tard », qui rouvre la fenêtre du début du tour (#106), et l'alerte sans MJ (#103).
  Ne pas étendre à d'autres sans le lui demander. Il **annonce** aux modules ce qui arrive et
  ce qu'il a fait, avec de quoi l'annuler ; un module de cartes en fait une carte. Sans ce module, une automatisation ne
  se voit que par Foundry et le système : texte flottant d'un état sur le jeton, carte de dégâts du système, jets.
- Il ne dépend que du système. Les autres modules l'appellent ; lui ne lit ni leurs drapeaux ni leur API. Seule
  exception, isolée dans un fichier : la **migration**, faite une fois par le MJ actif, qui reprend leurs anciens
  réglages et convertit leurs données (drapeaux d'effet, identifiants d'action). Un seul monde est en service : on ne
  garde pas un ancien identifiant pour éviter une migration.
- **Sans repli** : les versions des autres modules qui exigent le socle n'ont plus les règles déplacées, et le socle ne
  cohabite pas avec leurs versions d'avant (les mêmes règles s'appliqueraient deux fois).
- **Les données du système d'abord** : quand le système a un champ qui dit exactement la chose, le socle le lit et
  l'écrit, de préférence par un effet (son changement part avec lui), plutôt que d'exposer une valeur à lui. Une API ne
  sert que pour ce que le système ne sait pas porter. Jamais d'approximation écrite dans un champ du système.
- **Corriger une valeur du système en mémoire** : quand un effet ne sait pas dire la règle (vitesse divisée par deux ou
  nulle), le socle écrit la valeur nette dans le champ du système après son calcul, en mémoire, pour que tout lecteur
  l'ait sans connaître le socle ; la valeur d'avant reste publiée. Chaque correction de ce genre est une règle en manuel
  ou en auto (`speed.net`) : en manuel, le champ du système n'est pas touché. À décider avec l'humain pour chaque valeur.
- **Où ranger une donnée** : un **état** qui doit durer et se voir chez tous les joueurs est une donnée du document le
  plus précis (effet, puis objet, combattant, acteur) : champ du système s'il existe, sinon drapeau du module, documenté
  et public au même titre que l'API. Jamais sous `system.` : ce schéma est au système. Une valeur **calculée** qui ne
  dépend que du personnage (vitesse nette, actions perdues, ce qui joue sur ses jets et ses coûts) est publiée dans ses
  données préparées, à `actor.flags['cosmere-enhanced-system']`, en mémoire, refaite à chaque préparation et jamais
  enregistrée ; le socle enveloppe pour cela la préparation de l'acteur du système. Une fonction ne sert que quand la
  réponse dépend d'autre chose (une action, des cibles, des positions). Un **événement** est une annonce ; une
  **écriture soumise à des droits** est une fonction.
- **Visible sans autre module** : ce qu'un effet doit porter va d'abord dans ses champs natifs, que la fenêtre d'effet
  de Foundry montre et laisse modifier : origine (la source), durée, nom, description (la fin en clair), changements. Un
  drapeau ne sert qu'à ce qu'aucun champ ne sait dire, et il fait foi : le nom n'en est que l'affichage.
- **Tout ce qui se décrit est une donnée visible ; le code ne garde que la logique.** Ce qu'une condition fait est une
  liste de **changements de son effet** (clés `flags.cosmere-enhanced-system.rolls`, `.grants`, `.costs`, `.speed`,
  `.actions`, valeur en JSON), que le socle écrit en complétant les définitions des conditions du système ; n'importe
  quel effet peut porter les mêmes, avec ou sans condition. Une action se décrit par des **effets rangés dedans** (non
  transférés, posés à l'usage), des conditions retirées, des conditions exigées (de soi, des cibles), les états
  malgré lesquels elle est permise et la règle qu'elle propose (#50) : aucune empreinte d'action dans le code. Reste du
  code : un jet avec sa difficulté, une blessure, le retour à la vie, les dégâts d'Afflicted.
- **Le contenu qu'on ne peut pas modifier** (système, livres) se décrit de la même façon dans la liste intégrée du socle
  et le catalogue des modules. Le socle cherche ce que fait un objet **à son usage**, sans rien écrire dessus : ce qui est
  écrit sur l'objet d'abord, puis le catalogue, la liste intégrée, le texte. Jamais de règle d'objet à notre type.
- **L'effet qu'une action d'un livre porte déjà** (#57) : s'il donne le même bonus que les états de son entrée, il est suspendu
  en mémoire (`src/foundry/duplicates.ts`), sans champ de plus dans le format ni écriture sur l'objet.
- **Modificateur** (`modifiers`) : le même mot partout pour ce qui change une valeur calculée, avec sa source et un
  libellé affichable tel quel ; il se comprend seul. `rolls.resolve` rend le résultat net d'un jet et, par modificateur,
  ce qu'il est devenu. Le socle ne touche pas à la fenêtre de jet : un module d'interface applique et affiche.
- **Durée d'un état** : le format des effets de Foundry 14 (`duration`, `start`) dans les deux générations. En V13, les
  mêmes données sont dans des drapeaux de l'effet et le socle fait expirer l'effet à la place de Foundry. En V14 aussi, les
  étapes d'une rencontre sont au socle (`src/foundry/native-expiry.ts`) : Foundry se trompe de tour. Compter en tours d'un
  combattant se range en rounds (`src/states/turn-count.ts`).
- **Retenu par défaut, pas choisi par l'humain** (#44), à garder facile à changer : un état fini par sa durée est retiré
  (`removed`, `src/foundry/expiry.ts`).
- **Poser un état à la main est un interrupteur** (décision de l'humain du 2026-12-26, #49) : seule la valeur se demande.
  Une durée appartient à l'effet qui maintient l'état (un pouvoir, un effet créé dans la fenêtre de Foundry), pas à l'état.
- **Braced** : identifiant `braced`, dans la palette du jeton, sans être une condition complète du système ; il finit
  au déplacement, à l'attaque et à la fin de la rencontre.
- **Tours sans Advanced Encounters** : un tour finit quand le suivant commence, quand le round change ou quand la
  rencontre finit.
- La **position des jetons** (portée, ennemis à côté) se lit ici.
- En **manuel**, une règle ne s'applique que si quelqu'un la déclenche : par une carte, pour celles qui en ont une dans
  le module de cartes (santé à 0, blessure, reprendre conscience), sinon à la main. L'**annulation** n'est offerte que
  quand elle est simple (remettre un état retiré) ; les dégâts ont celle du système.
- Si appliquer une règle aux jets devient nécessaire sans module de cartes, cette application viendra ici : la donnée
  y est déjà.
- Chaque règle est en manuel ou en auto ; un choix général les règle toutes, puis chacune se change. Par règle, parce
  que les modules d'origine en automatisent déjà certaines et pas d'autres. Réglage du monde `automation`.
- **V13** : seules les fins d'état déjà automatisées par ces modules y sont reprises. Ce que l'humain a accepté de voir
  changer en V13 : la vitesse affichée par la fiche (−5 après s'être relevé ; vitesse nette quand `speed.net` est en auto),
  Braced dans la palette du jeton, les règles de tour sans Advanced Encounters. **V14** : les durées sont les champs
  natifs de l'effet, et tout état à durée finit seul.
- Un effet se lit par ses données ; le montant écrit dans son nom (`Afflicted [1d4 vital]`) n'est qu'un repli, pour les
  effets écrits à la main.
- L'API et le format des données : `docs/api.md` et `src/api/types.ts`, validés par l'humain le 2026-12-24 (issue #3).
  Les changer est sa décision.
- **Correctif du Handbook** (#59, `src/foundry/handbook-erudition.ts`) : retirer Érudition défait ses choix, quel que soit le
  réglage d'automatisation ; le socle appelle la macro du Handbook avec le personnage, sans rien écrire sur ses objets. La
  correction s'éteint d'elle-même si la règle du talent passe le personnage.
- Même traitement quelle que soit la source : un état agit pareil, posé sur le personnage ou venu d'un objet. Seule sa
  fin dépend de la source, et le socle ne supprime jamais l'effet d'un objet.
- **Qui écrit** (décisions de l'humain du 2026-12-25) : un seul client, toujours. Un geste se joue et s'annonce chez qui le
  fait, avec ou sans MJ, s'il a des droits sur les personnages à écrire (`isAuthor`, `src/foundry/environment.ts`, quand le
  déclencheur est vu de tous) ; le MJ actif fait le reste (tours, vision, personnages sans droits). `rules.run` va au MJ
  actif, sauf la blessure, dont le dé est à qui clique. Détail : `docs/api.md`, § 6.

## Versions visées

| Dépendance | Version | Source |
| --- | --- | --- |
| Foundry VTT | 13.351 et 14.371 | code non public : pas de lien |
| Système `cosmere-rpg` | 3.2.2 (minimum déclaré 3.0.0) | `the-metalworks/cosmere-rpg`, tag `release-3.2.2` |

Lire le code d'une dépendance à son tag (clone en lecture seule hors du dépôt), jamais sa branche principale. Ces
versions sont tenues à jour par des issues de ce dépôt quand elles changent.

**Système 3.2.2** : le 3.2.2 est la version visée en Foundry 13 ; son contenu officiel est le Stormlight Handbook 3.1.1
(jamais la 3.1.0, qui casse sous Windows). En Foundry 14, le banc sert le système porté.

## Ce qu'il faut savoir

Lu dans le code, sauf « essayé ». Système : `the-metalworks/cosmere-rpg`, tag `release-3.2.2`.

- **États** : le système en déclare 22 (`src/system/config.ts`), les affiche et refuse la pose à un immunisé
  (`toggleStatusEffect`, `src/system/documents/actor.ts`). Aucune règle, durée ni fin ; Exhausted ne change aucun jet.
- **Packs d'actions** : ceux du système sont des actions qui donnent leur contenu quand on les glisse sur un personnage
  (règle `add-to-actor` → `grant-items`, `src/packs/actions/basic-actions-pack.json`), puis se retirent. Un compendium du
  système ne se modifie pas : « étendre » veut dire ajouter nos actions quand son pack est glissé.
- **Usage de ce qui n'est pas une action** (talent) : `actor.useItem` publie la description sans émettre
  `cosmere-rpg.preUseItem` ni `useItem`. Le socle enveloppe la méthode (`src/sheet/after-use.ts`).
- **Fiche** : elle liste toutes les actions que l'acteur possède, sans condition d'affichage
  (`src/system/applications/actor/components/actions-list.ts`) ; `cosmere-rpg.preUseItem` peut refuser un usage.
- **Fenêtre « vitesse » de la fiche** : elle travaille sur la donnée préparée de l'acteur et l'enregistre en entier, bonus des
  effets compris (`src/system/applications/actor/dialogs/configure-movement-rate.ts`).
- **Clic droit dans une fenêtre de Foundry** (essayé) : reçu par `contextmenu` en V13, par `auxclick` en V14.
- **Vitesse** : `system.movement.<mode>.rate` a `derived` (tiré de Speed, calculé **après** les effets), `override`,
  `useOverride` et `bonus` ; sa valeur est la base plus le bonus (`src/system/data/fields/derived-value-field.ts`,
  `prepareDerivedData` de `src/system/documents/actor.ts`). Un effet peut donc ajouter ou retirer des pieds (−5 après
  s'être relevé), mais ni diviser par deux ni forcer 0 : le bonus s'ajoute aussi à un `override`.
- **Créer un effet à un seul état** : donner un `_id`, sinon la création échoue (`src/system/documents/active-effect.ts`).
- **Changement d'effet vers un drapeau** (essayé, V13 et V14) : il s'applique en mémoire (ajouter des nombres ou des
  listes JSON, remplacer par un texte ou du JSON), chez le MJ comme chez le joueur, aussi depuis l'effet d'un objet, et
  rien n'est enregistré. En V14 un changement est `{ key, value, type, phase }` ; la forme `mode` est convertie à la
  création.
- **Effet à niveaux** : le système multiplie chaque changement d'un effet cumulable comme une formule (`( valeur ) * niveaux`,
  `apply` de `src/system/documents/active-effect.ts`), ce qui casse du JSON : le socle retire ses clés de l'application de
  Foundry (`skipContributions`) et lit les effets lui-même.
- **Hooks d'un effet** : `createActiveEffect`, `update…` et `delete…` partent quand l'acteur est déjà préparé, mais avant que
  les jetons non liés aient hérité du changement.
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
- **Régions de scène, Foundry 14** (essayé) : `canvas.regions.placeRegion` place une région à la souris, joueur compris, monde
  hors pause. `updateToken` reçoit `options._priorRegions` ; `_regions` du jeton tient compte de la hauteur. Foundry ne coupe un
  déplacement au bord d'une région que si un comportement actif écoute l'entrée. La case « Hidden » coupe la région (lu, non essayé). Pendant
  un `move`, l'infusion a deux effets (`allInfusions` garde celui de la liste de l'auteur). Zones : `docs/api.md`, § 11.
- **Tuiles** (essayé, V13 et V14) : seul un MJ en crée ou en supprime. `x`, `y` : le coin haut gauche en V13, le point d'ancrage
  (le milieu par défaut) en V14, qui nomme aussi la tuile d'après son fichier. `grid.getSnappedPoint` en `VERTEX` à
  `resolution: 2` s'arrête aux quarts de case, pas aux demi-cases. Les icônes `.webp` de Foundry ont un fond opaque : sur une
  carte, elles se voient comme des vignettes.
- **Durées en rounds** : la règle les finit au début de la même phase du round suivant (PJ rapides, PNJ rapides, PJ
  lents, PNJ lents). Une durée en rounds sans événement prend ce sens dans les deux générations (décision de l'humain du
  2026-12-29, #24) : `byPhase` de `src/states/expiry.ts`, phase de départ dans le drapeau `phase` de l'effet.

## Contenu sous licence

Ce dépôt est public et MIT : ni texte, ni image, ni capture des livres ou des modules payants. Une action d'un livre se
désigne dans le catalogue par l'empreinte de son identifiant, comme le fait déjà le fork d'Advanced Encounters. Les bancs
se servent d'objets fictifs.

La liste intégrée (`src/catalog/builtin.ts`) est générée hors du dépôt : la source, avec les identifiants en clair, est dans
le cache du poste (`catalogue-socle/gen.mjs`). Ne pas la modifier à la main.

## Connaissances nouvelles

Ce qui servirait au-delà de ce module (Foundry, système, modules tiers) se fait savoir aussitôt par l'outil `remonter`
du gouverneur (skill `remontee`) : un sujet par appel, compréhensible seul.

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
  `tests/e2e/bench-module/repos.mjs` : ne pas les modifier, un écart se signale par l'outil `remonter`.
- Le service de bancs du poste lance Foundry ; seul `FOUNDRY_BANCS_JETON` est requis, jamais dans le dépôt. Sans lui :
  « banc en jeu non disponible », sans repli. Le banc n'est pas dans la CI.
- `bench-module/` (`ces-banc`, toujours actif) attend le repos de la page et, après chaque essai, rend au monde l'état
  préparé par `seed.ts` : un essai ne restaure rien lui-même.
- Un essai utilise `gm` et `player` (`fixtures.ts`), qui échouent sur une erreur de console venue du module. Pour « rien ne
  se passe » : `settled` (`foundry.ts`), jamais d'attente fixe.
- L'étiquette `@encounters` joue un essai avec la dernière release du fork d'Advanced Encounters, que l'instance sert
  (`E2E_ENCOUNTERS_MODULE=<dossier>` lie à sa place un fork construit) ; sans étiquette, le module est seul.
- L'étiquette `@rule` active `rule-module/` (`ces-banc-regle`), qui enregistre un type d'action et un type d'événement de
  règle d'objet.
- L'étiquette `@handbook` active le Stormlight Handbook que le service fournit (table des blessures de Shardblade) ; rien
  de son contenu n'est recopié.
- `dependencies.spec.ts` ne touche pas au module : il vérifie ce que Foundry, le système et Advanced Encounters font et
  sur quoi l'API est bâtie. Un échec y annonce un changement d'une dépendance.
- Deux générations : construire une fois, puis `npx playwright test --output test-results/v13` et `v14`, en même temps si l'on
  veut : chacune lie sa copie de `dist/` (`built-module.ts`), avec une version que les modules qui exigent le socle acceptent.
  Une suite se coupe en parts simultanées avec `--shard=1/2`, un `E2E_PART` et un `--output` différents pour chacune.
