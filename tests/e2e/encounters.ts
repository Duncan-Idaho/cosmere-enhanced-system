// Advanced Encounters pour le banc : l'instance sert déjà la dernière release du fork (kit/BANCS.md, « Dépendances
// servies par l'instance »). `E2E_ENCOUNTERS_MODULE=<dossier>` lie à sa place un fork construit à essayer.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface LinkedModule {
  folder: string;
  version: string;
}

/** Le module à lier à la place de celui de l'instance, ou undefined pour jouer avec celui-ci. */
export function encountersModule(): LinkedModule | undefined {
  const given = process.env.E2E_ENCOUNTERS_MODULE;
  if (!given) return undefined;
  const folder = path.resolve(given);
  const manifest = JSON.parse(readFileSync(path.join(folder, 'module.json'), 'utf8')) as {
    version: string;
  };
  return { folder, version: manifest.version };
}
