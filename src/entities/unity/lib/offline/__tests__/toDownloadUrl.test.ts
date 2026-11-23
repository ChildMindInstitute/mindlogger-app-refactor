import { toDownloadUrl } from '../toDownloadUrl';

describe('toDownloadUrl', () => {
  it('turns a GitHub page link into the raw file link', () => {
    expect(
      toDownloadUrl(
        'https://github.com/natalia-muzyka/Drawing/blob/main/cursive-1.png',
      ),
    ).toBe(
      'https://raw.githubusercontent.com/natalia-muzyka/Drawing/refs/heads/main/cursive-1.png',
    );
  });

  it('drops ?raw=true from GitHub links', () => {
    expect(
      toDownloadUrl(
        'https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true',
      ),
    ).toBe(
      'https://raw.githubusercontent.com/TwigAy-CMI/TestingLoadImages/refs/heads/main/DotMask.png',
    );
  });

  it('keeps encoded spaces in GitHub links', () => {
    expect(
      toDownloadUrl(
        'https://github.com/natalia-muzyka/Drawing/blob/main/next%20button.png',
      ),
    ).toBe(
      'https://raw.githubusercontent.com/natalia-muzyka/Drawing/refs/heads/main/next%20button.png',
    );
  });

  it('leaves links that are not on GitHub alone', () => {
    const url =
      'https://headsupfortails.com/cdn/shop/articles/Welcoming_a_Cat_to_a_New_Home_x630.jpg?v=1741258295';

    expect(toDownloadUrl(url)).toBe(url);
  });

  it('removes spaces, like Unity does', () => {
    expect(toDownloadUrl(' https://example.com/a b.png ')).toBe(
      'https://example.com/ab.png',
    );
  });
});
