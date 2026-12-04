import { toDownloadUrl } from '../toDownloadUrl';

const GITHUB_RAW = 'https://raw.githubusercontent.com';

describe('toDownloadUrl', () => {
  it.each([
    {
      name: 'turns a GitHub page link into the raw file link',
      url: 'https://github.com/natalia-muzyka/Drawing/blob/main/cursive-1.png',
      expected: `${GITHUB_RAW}/natalia-muzyka/Drawing/refs/heads/main/cursive-1.png`,
    },
    {
      name: 'drops ?raw=true from GitHub links',
      url: 'https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true',
      expected: `${GITHUB_RAW}/TwigAy-CMI/TestingLoadImages/refs/heads/main/DotMask.png`,
    },
    {
      name: 'keeps encoded spaces in GitHub links',
      url: 'https://github.com/natalia-muzyka/Drawing/blob/main/next%20button.png',
      expected: `${GITHUB_RAW}/natalia-muzyka/Drawing/refs/heads/main/next%20button.png`,
    },
    {
      name: 'leaves links that are not on GitHub alone',
      url: 'https://headsupfortails.com/cdn/shop/articles/Welcoming_a_Cat_to_a_New_Home_x630.jpg?v=1741258295',
      expected:
        'https://headsupfortails.com/cdn/shop/articles/Welcoming_a_Cat_to_a_New_Home_x630.jpg?v=1741258295',
    },
    {
      name: 'rewrites www.github.com links too',
      url: 'https://www.github.com/natalia-muzyka/Drawing/blob/main/cursive-1.png',
      expected: `${GITHUB_RAW}/natalia-muzyka/Drawing/refs/heads/main/cursive-1.png`,
    },
    {
      name: 'leaves other hosts alone even when the link contains github.com',
      url: 'https://example.com/github.com/blob/a.png',
      expected: 'https://example.com/github.com/blob/a.png',
    },
    {
      name: 'removes spaces, like Unity does',
      url: ' https://example.com/a b.png ',
      expected: 'https://example.com/ab.png',
    },
  ])('$name', ({ url, expected }) => {
    expect(toDownloadUrl(url)).toBe(expected);
  });
});
