/**
 * Turns a link from a MERIT config into the URL that actually serves the file.
 *
 * Configs often use GitHub page links, e.g.
 *   https://github.com/natalia-muzyka/Drawing/blob/main/cursive-1.png
 * which return GitHub's web page for the file, not the file itself. Unity
 * rewrites these to the raw file before downloading:
 *   https://raw.githubusercontent.com/natalia-muzyka/Drawing/refs/heads/main/cursive-1.png
 *
 * This does the same rewrite, matching Unity's (SingleResourceBase.cs and
 * CompoundObjectRes.cs), so we download exactly the file Unity would have.
 * Links that aren't on GitHub only have spaces removed.
 */
export const toDownloadUrl = (url: string): string => {
  // Unity strips spaces from every link.
  let result = url.replace(/ /g, '');

  if (result.includes('github.com')) {
    result = result
      .replace(/github\.com/g, 'raw.githubusercontent.com')
      .replace(/blob/g, 'refs/heads')
      .replace(/\?raw=true/g, '');
  }

  return result;
};
