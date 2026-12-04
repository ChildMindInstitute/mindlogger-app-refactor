import { buildAssetPaths } from '../meritPaths';
import { MeritMocks } from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

describe('buildAssetPaths', () => {
  it.each([
    {
      name: 'names each file after a hash of its URL and keeps the extension',
      url: 'https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true',
      expected: /^merit\/item-1\/1815549487\.png$/,
    },
    {
      name: 'leaves off the extension when the URL has none',
      url: 'https://example.com/files/no-extension',
      expected: /^merit\/item-1\/\d+$/,
    },
  ])('$name', ({ url, expected }) => {
    expect(buildAssetPaths('item-1', [url]).get(url)).toMatch(expected);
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
