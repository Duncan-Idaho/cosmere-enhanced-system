---
contract: 1
delivery: production
merge: auto
close:
  default: agent
central: false
publish:
  commands:
    - run: gh release create
      label: Publier une release sur GitHub
---

# Contrat du projet

Ce fichier est importé par le `CLAUDE.md` du dépôt (ligne `@.claude/contract.md`) : toute session ouverte ici le lit.

## Livraison

Une session livre jusqu'à la production : PR vers `main`, fusion, et au besoin une **release** GitHub stable ; publiée,
l'Action `release.yml` y attache `module.json` et `module.zip`. Pas de pré-release (décision de l'humain). Le numéro suit
SemVer : un changement incompatible de l'API publique est une version majeure. La première release est la 1.0.0.

Publier une fois la PR fusionnée et la CI de `main` verte, quand le travail change ce que reçoit une
installation (code, manifeste, langues, packs) ; sinon, pas de release. La commande :
`gh release create v<version> --target main --title v<version> --generate-notes`.
La clé `publish` de l'en-tête le prévoit : une fois accordée par l'humain dans la web du gouverneur, la
session publie sans redemander. La commande se lance depuis le clone du dépôt, sans `--repo` ni `-R`.

## Validation

`npm run build`, `npm run typecheck`, `npm run lint` et `npm test` verts en local, puis la CI verte. Un changement
visible en jeu est essayé par le banc, en Foundry 13 et 14 ; ce qui n'a pas pu l'être est dit dans l'issue.

## Fusion

La session fusionne elle-même sa PR, sans `--admin`, **après** la CI verte : `gh pr checks <n> --watch`, puis
`gh pr merge <n> --merge`. Pas de `--auto`, qui fusionnerait sans attendre la CI quand `main` n'exige aucune vérification.

## Fermeture

La session ferme l'issue quand sa PR est fusionnée et la CI verte. Une issue dont le champ `Fermeture` vaut `humain`
reste ouverte. Statut et champs natifs de GitHub (`Attente`, `Modele`, `Priority`, `Fermeture`), jamais de label d'état.

## Quand solliciter l'humain

- Décision irréversible ou structurante : API publique, format des données, version majeure ; exigence ambiguë.
- Tout changement du jeu en Foundry 13 par rapport à ce que faisaient les modules d'origine.
- Recette en jeu (fin de jalon).
- Tout ce qui toucherait au contenu sous licence (textes et images des livres et des modules payants).
- Sinon, décider seul et écrire la décision dans l'issue.

## Modèles

Fable pour ce qui engage plusieurs modules et se rattrape mal : conception de l'API et du format des données, ordre des
événements d'un tour, relecture d'ensemble avant une version majeure. Opus pour une conception ou un arbitrage délicat
à l'intérieur du module ; Sonnet pour le travail courant (code déplacé avec ses tests, réglages, packs, documentation).
