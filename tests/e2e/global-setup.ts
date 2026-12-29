// Banc par le service de bancs du poste : réserve une place, lie nos dossiers dans l'instance, active les modules et
// prépare le monde ; la fonction rendue libère la place, même en échec. Sans service : « banc en jeu non disponible ».
import { builtModule } from './built-module';
import { encountersModule } from './encounters';
import { miseEnPlace } from './kit/mise-en-place.mjs';
import { ALWAYS, checkVersion, ENCOUNTERS, setModules } from './modules';
import { seedWorld } from './seed';
import { MODULE_ID, WORLD } from './world';

export default async function globalSetup(): Promise<() => Promise<void>> {
  const encounters = encountersModule();
  const generation = process.env.E2E_GENERATION ?? '13';
  return miseEnPlace({
    module: MODULE_ID,
    // `E2E_GENERATION=14` : la même suite sur Foundry 14, avec le système Cosmere porté que sert le service.
    generation,
    // dist/ : le module construit (`npm run build`, fait par `npm run test:e2e`).
    liens: [
      builtModule(generation),
      'tests/e2e/bench-module',
      'tests/e2e/rule-module',
      ...(encounters ? [encounters.folder] : []),
    ],
    modules: ALWAYS,
    mj: WORLD.gm,
    joueurs: [WORLD.player, WORLD.second],
    preparer: async (page) => {
      if (encounters) await checkVersion(page, ENCOUNTERS, encounters.version);
      // Le kit ne dit que les modules actifs ici : la version du fork que les essais `@encounters` activeront.
      const served = await page.evaluate(
        (id) => game.modules.get(id)?.version as string | undefined,
        ENCOUNTERS,
      );
      console.log(`[banc] ${ENCOUNTERS} : ${served ?? 'absent de l’instance'}`);
      await setModules([page], []);
      // Le monde d'une instance V14 s'ouvre en pause, et le joueur ne bouge alors pas son jeton.
      await page.evaluate(() => {
        if (game.paused) game.togglePause(false, { broadcast: true });
      });
      await seedWorld(page);
    },
  })();
}
