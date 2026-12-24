import { describe, expect, it } from 'vitest';
import { releaseManifest } from '../scripts/release-manifest';

describe('releaseManifest', () => {
  const url = 'https://example.test/module';

  it('pose la version, le manifeste fixe et le zip du tag', () => {
    expect(releaseManifest({ url }, 'v1.2.3')).toEqual({
      url,
      version: '1.2.3',
      manifest: `${url}/releases/latest/download/module.json`,
      download: `${url}/releases/download/v1.2.3/module.zip`,
    });
  });

  it('refuse un tag inattendu', () => {
    expect(() => releaseManifest({ url }, 'latest')).toThrow();
  });
});
