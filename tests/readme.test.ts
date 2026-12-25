import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { examples, readme } from './readme';

interface Conflict {
  id: string;
  compatibility?: { maximum: string };
}

const manifest = JSON.parse(readFileSync('module.json', 'utf8')) as {
  relationships: { conflicts: Conflict[] };
};

describe('README', () => {
  it('donne des exemples qui sont du JavaScript valide', () => {
    const AsyncFunction = (async () => {}).constructor as new (code: string) => unknown;
    expect(examples()).toHaveLength(5);
    for (const code of examples()) expect(() => new AsyncFunction(code)).not.toThrow();
  });

  it('nomme les mêmes modules incompatibles que le manifeste, avec les mêmes versions', () => {
    for (const { id, compatibility } of manifest.relationships.conflicts) {
      const row = readme()
        .split('\n')
        .find((line) => line.startsWith('|') && line.includes(`\`${id}\``));
      expect(row, id).toBeDefined();
      if (compatibility) expect(row).toContain(`${compatibility.maximum} and earlier`);
    }
  });
});
