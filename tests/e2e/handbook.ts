// Prend un objet du Stormlight Handbook pour un essai, par l'empreinte de son identifiant ; rien de son contenu n'est recopié.
import type { Page } from '@playwright/test';
import { HANDBOOK } from './modules';
import { MODULE_ID } from './world';

/** Un pouvoir se désigne par son identifiant, celui de sa surge ; le reste, par son empreinte. */
export const BOOK = {
  flyingAce: '919403e547f950f07edf871bc0b07ec65c5538589a2336dfa4d50584dd0ccdf8',
  multipleLashings: '0e7eeaefd8139256eddb1015ace1c585617162b68f9197825fa25962f5408047',
  groupFlight: '3670c4d650fc74acbc04753cc29bb8d683754efcd8f45cb2a12a6d9e616951d0',
  aerialSquadron: '997c633ce71ec722a0cc63611a6e0b6e7b81a0a69d27a3d84d1552a4ba9b65c7',
  livingAdhesion: 'f8bd54daf57dc55b24a21106f2dd9133297867754a1e7fa9c25e960f5e30cf0b',
  extendedAdhesion: '248335efd75cc34b3cc97a8de3034030b69e8708d4f3e918eb65e8c3ff19d2bb',
  extendedTension: '798e3a13c2463ceef39b4461f39b4c90f2f17f740f9c7cc772a695a6e1fb7a39',
  hardenedDefense: 'adc2fb8c022d7caaebf58eaccd6c61f6a2b5cd7df3d46224e723d5b75b200fc7',
  clothsmith: 'bb11f53552b5eab6ebabf289b043256518f1f6fb65350de9d050b9cb64a26c97',
  adhesion: '0087c8b2ff240c7c861aa60f83eb81daad086190b9fceecd2272eb061e1592b5',
  cohesion: '4e1f11675e8da9741aee312a9d9d766c419563378d170147a33afaad3ce715a2',
  gravitation: 'a6b661a266d63d6a28f2cc250b6b343ee485f6850adc93229829749ac2b67b4e',
  tension: '3d34025b93d0dca03f260368811ca89606892242238c648a84077e7844b5a537',
  regrowth: '4eed6976b77d23163e16360fe2705d6e3d389574d9af9bddc1e982df4a2485df',
  disguise: '9a991095a5b08768a7040ffa00827cdc87001afe507dfcf7e8ffcb8ffd091d59',
  lingering: 'c313420c7524080be59831a076b333ce20f4188b5cc786715bca47c252f5df7e',
  distant: 'ce845803ab16a7e6dd68f07dd35fc493af5c699c53df75f10b87c18dbf7f5199',
  deepenedBond: '9b223e612efa7b685a0abe4b3a4a1c8bccb6fad0e85e27d364428b5ed32b251f',
  reclamation: '656c9f7e25b46835ee218398892b7e00a9a3b0600d5672791a17002d6ed084fc',
} as const;

export type BookItem = keyof typeof BOOK | 'grv' | 'adh' | 'tsn' | 'chs' | 'prg' | 'ill' | 'abr';

/** Donne ces objets du livre au personnage, avec ces rangs dans les surges nommées. */
export const give = (
  page: Page,
  actor: string,
  wanted: readonly BookItem[],
  ranks: Record<string, number> = {},
) =>
  page.evaluate(
    async ({ id, handbook, prints, name, ranks }) => {
      const { catalog } = game.modules.get(id).api;
      const owner = game.actors.getName(name);
      const packs = game.packs.filter(
        ({ metadata }: any) => metadata.packageName === handbook && metadata.type === 'Item',
      );
      for (const wanted of prints) {
        let found: any = null;
        for (const pack of packs) {
          const index = await pack.getIndex({ fields: ['system.id'] });
          const entry = index.find(({ type, system }: any) =>
            wanted.length === 3
              ? type === 'power' && system?.id === wanted
              : !!system?.id &&
                ['talent', 'action'].includes(type) &&
                catalog.fingerprint(system.id) === wanted,
          );
          if (entry) found = await pack.getDocument(entry._id);
          if (found) break;
        }
        if (!found) throw new Error(`absent du Handbook : ${wanted}`);
        await owner.createEmbeddedDocuments('Item', [found.toObject()]);
      }
      const update = Object.entries(ranks).map(([surge, rank]) => [
        `system.skills.${surge}.rank`,
        rank,
      ]);
      if (update.length) await owner.update(Object.fromEntries(update));
    },
    {
      id: MODULE_ID,
      handbook: HANDBOOK,
      prints: wanted.map((each) => (each in BOOK ? BOOK[each as keyof typeof BOOK] : each)),
      name: actor,
      ranks,
    },
  );
