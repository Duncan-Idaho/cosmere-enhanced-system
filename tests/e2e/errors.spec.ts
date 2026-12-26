// Le contrôle des erreurs lui-même : sans lui, une écoute du module qui lève une erreur laisserait la suite verte.
import { expect, moduleErrors, test } from './fixtures';
import { MODULE_ID } from './world';

test('une erreur levée dans une écoute du module est relevée', async ({ gm, knownErrors }) => {
  const marker = 'erreur provoquée par l’essai';
  // Elle est voulue : le contrôle de fin d'essai ne doit pas la compter.
  knownErrors.push(marker);
  const seen = gm.erreurs.length;

  // L'écoute `preUpdateActiveEffect` du module lit les drapeaux des données reçues : ceux-ci lèvent.
  await gm.page.evaluate((marker) => {
    Hooks.callAll(
      'preUpdateActiveEffect',
      {},
      {
        get flags(): never {
          throw new Error(marker);
        },
      },
    );
  }, marker);

  await expect
    .poll(() => moduleErrors(gm.erreurs.slice(seen)).filter((error) => error.includes(marker)))
    .not.toEqual([]);
  expect(moduleErrors(gm.erreurs.slice(seen)).join('\n')).toContain(`/modules/${MODULE_ID}/`);
});
