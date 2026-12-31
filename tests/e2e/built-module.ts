// Le module construit, tel que le banc le lie : une copie de dist/ par génération, pour que les deux instances ne se
// partagent pas les compendiums ouverts, avec une version de publication, car les modules qui exigent le socle en
// demandent une minimale (la source dit 0.0.0 : le tag la donne à la publication).
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Au-dessus de toute version exigée. */
const VERSION = '99.0.0';

export function builtModule(generation: string): string {
  // Deux parts d'une même génération (`--shard`) lancées ensemble : chacune sa copie.
  const part = process.env.E2E_PART ? `-${process.env.E2E_PART}` : '';
  const folder = path.resolve('.cache', 'banc', `v${generation}${part}`);
  rmSync(folder, { recursive: true, force: true });
  cpSync('dist', folder, { recursive: true });
  const file = path.join(folder, 'module.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as object;
  writeFileSync(file, `${JSON.stringify({ ...manifest, version: VERSION }, null, 2)}\n`);
  return folder;
}
