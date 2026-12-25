import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it, vi } from 'vitest';

const outDir = mkdtempSync(join(tmpdir(), 'cosmere-enhanced-system-'));

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(outDir, { recursive: true, force: true });
});

describe('module construit', () => {
  it('contient les fichiers déclarés au manifeste et se charge', async () => {
    await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } });

    const manifest = JSON.parse(readFileSync(join(outDir, 'module.json'), 'utf8')) as {
      esmodules: string[];
      styles: string[];
      languages: { path: string }[];
    };
    const files = [
      ...manifest.esmodules,
      ...manifest.styles,
      ...manifest.languages.map(({ path }) => path),
      'README.md',
      'LICENSE',
    ];
    for (const file of files) expect(existsSync(join(outDir, file)), file).toBe(true);

    const hooks = new Map<string, () => void>();
    vi.stubGlobal('Hooks', {
      once: (name: string, callback: () => void) => hooks.set(name, callback),
    });
    await import(pathToFileURL(join(outDir, 'cosmere-enhanced-system.js')).href);
    expect([...hooks.keys()]).toEqual(['init', 'ready']);
  }, 60_000);
});
