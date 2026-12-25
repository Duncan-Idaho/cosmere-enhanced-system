// Les exemples du README marchent : chacun est joué tel qu'écrit, par une MJ avec un jeton sélectionné.
import { examples } from '../readme';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { attendrePret } from './kit/foundry.mjs';
import { WORLD } from './world';

test('les exemples du README s’exécutent sans erreur', async ({ gm }) => {
  const { page } = gm;
  await page.evaluate((name) => {
    canvas.tokens.placeables.find((token: any) => token.name === name).control();
  }, WORLD.character);
  try {
    for (const code of examples()) {
      await page.evaluate(async (code) => {
        const AsyncFunction = (async () => {}).constructor as new (code: string) => () => unknown;
        await new AsyncFunction(code)();
      }, code);
      await settled(page);
    }
    expect(
      await page.evaluate((name) => [...game.actors.getName(name).statuses], WORLD.character),
    ).toEqual([]);
  } finally {
    // Les hooks et le catalogue des exemples restent sinon dans la page.
    await page.reload();
    await attendrePret(page);
  }
});
