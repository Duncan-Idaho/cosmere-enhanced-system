// La recette de la 1.0.0 (tests/e2e/kit/BANCS.md) : le module seul, un monde français prêt à vérifier.
//   npm run build && node tests/e2e/recette.mjs tests/e2e/recette.json
/* global game, Actor, Scene, CONST */
import { recette } from './kit/recette.mjs';

const MODULE = 'cosmere-enhanced-system';

await recette(undefined, {
  module: MODULE,
  liens: ['dist'],
  preparer: async (page) => {
    await page.evaluate(async (id) => {
      await game.settings.set(id, 'actionsOffered', 'yes');
      await game.settings.set(id, 'automation', { default: 'auto', rules: {} });
      const player = game.users.getName('Joueur');
      const hero = await Actor.create({
        name: 'Héros',
        type: 'character',
        ownership: { default: 0, [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
        system: {
          attributes: {
            str: { value: 2 },
            spd: { value: 2 },
            wil: { value: 2 },
            awa: { value: 1 },
          },
        },
      });
      await player.update({ character: hero.id });
      // Un personnage neuf est à 0 de santé et de focus.
      await hero.update({ 'system.resources.hea.value': 12, 'system.resources.foc.value': 4 });
      const documents = await game.packs.get(`${id}.actions`).getDocuments();
      await hero.createEmbeddedDocuments('Item', [
        ...documents.map((document) => document.toObject()),
        // Une action qu'aucune exigence ne limite, pour voir ce qu'Unconscious interdit.
        { name: 'Action d’essai', type: 'action', system: { id: 'action-d-essai' } },
      ]);
      const enemy = await Actor.create({ name: 'Adversaire', type: 'adversary' });
      const scene = await Scene.create({
        name: 'Recette',
        width: 3000,
        height: 1600,
        padding: 0,
        grid: { size: 100, distance: 5, units: 'ft' },
        tokenVision: false,
        // Sans lumière ni fond, rien ne distingue ce qu'un Disoriented voit du reste.
        environment: { globalLight: { enabled: true } },
        backgroundColor: '#b8b0a0',
        initial: { x: 1500, y: 800, scale: 0.6 },
      });
      await scene.activate();
      await scene.createEmbeddedDocuments('Token', [
        { name: hero.name, actorId: hero.id, actorLink: true, x: 700, y: 700 },
        { name: enemy.name, actorId: enemy.id, actorLink: true, x: 1300, y: 700 },
      ]);
    }, MODULE);
  },
});
