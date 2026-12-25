// Le module sans le module du banc, comme chez l'utilisateur : `repos.mjs` remplace `Hooks.on` et peut masquer une
// erreur de démarrage.
import { expect, test } from './fixtures';
import { BENCH } from './modules';
import { attendrePret } from './kit/foundry.mjs';
import { MODULE_ID } from './world';

test('sans le module du banc, le module démarre en entier', async ({ gm }) => {
  const { page } = gm;
  const setBench = async (active: boolean) => {
    await page.evaluate(
      async ({ bench, active }) => {
        const configuration = game.settings.get('core', 'moduleConfiguration');
        await game.settings.set('core', 'moduleConfiguration', {
          ...configuration,
          [bench]: active,
        });
      },
      { bench: BENCH, active },
    );
    await page.reload();
    await attendrePret(page);
  };
  try {
    await setBench(false);
    expect(
      await page.evaluate((id) => {
        const keys = [...game.settings.settings.keys()] as string[];
        return {
          api: !!game.modules.get(id).api,
          settings: ['sheet', 'refuseForbidden'].filter((key) => keys.includes(`${id}.${key}`)),
        };
      }, MODULE_ID),
    ).toEqual({ api: true, settings: ['sheet', 'refuseForbidden'] });
  } finally {
    await setBench(true);
  }
});
