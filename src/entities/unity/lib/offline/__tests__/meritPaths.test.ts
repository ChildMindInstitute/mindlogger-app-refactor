import {
  buildAssetPaths,
  getConfigPath,
  getItemDir,
  toAbsolutePath,
} from '../meritPaths';

jest.mock('react-native-file-access', () => ({
  Dirs: { DocumentDir: '/documents' },
}));

const DOT_MASK_URL =
  'https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true';

describe('meritPaths', () => {
  it('builds the item folder and config path', () => {
    expect(getItemDir('item-1')).toBe('merit/item-1');
    expect(getConfigPath('item-1')).toBe('merit/item-1/config.json');
  });

  it('turns a saved path into a full path in the documents folder', () => {
    expect(toAbsolutePath('merit/item-1/config.json')).toBe(
      '/documents/merit/item-1/config.json',
    );
  });

  describe('buildAssetPaths', () => {
    it('names each file after a hash of its URL and keeps the extension', () => {
      const paths = buildAssetPaths('item-1', [DOT_MASK_URL]);

      expect(paths.get(DOT_MASK_URL)).toBe('merit/item-1/1815549487.png');
    });

    it('gives the same URL the same path every time', () => {
      const first = buildAssetPaths('item-1', [DOT_MASK_URL]);
      const second = buildAssetPaths('item-1', [DOT_MASK_URL]);

      expect(first.get(DOT_MASK_URL)).toBe(second.get(DOT_MASK_URL));
    });

    it('leaves off the extension when the URL has none', () => {
      const url = 'https://example.com/files/no-extension';
      const paths = buildAssetPaths('item-1', [url]);

      expect(paths.get(url)).toMatch(/^merit\/item-1\/\d+$/);
    });

    it('adds a suffix when two different URLs get the same hash', () => {
      // "Aa" and "BB" produce the same hash, so these two URLs collide.
      const first = 'https://example.com/Aa.png';
      const second = 'https://example.com/BB.png';

      const paths = buildAssetPaths('item-1', [first, second]);
      const firstPath = paths.get(first);

      expect(paths.get(second)).toBe(firstPath?.replace('.png', '_1.png'));
    });
  });
});
