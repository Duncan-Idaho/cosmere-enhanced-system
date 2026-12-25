// Les exemples du README : ses blocs « js », chacun une macro de script à part.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const readme = () =>
  readFileSync(path.resolve('README.md'), 'utf8').replaceAll('\r\n', '\n');

export const examples = () =>
  [...readme().matchAll(/^```js\n([\s\S]*?)^```$/gm)].map((match) => match[1]!);
