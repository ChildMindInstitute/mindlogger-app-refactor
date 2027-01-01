/**
 * Where MERIT offline files live on the device:
 * <documents>/merit/<item id>/<hash of url>.<ext>. Paths are stored relative
 * to the documents folder and made full only when needed.
 *
 * See unity/README.md, "Offline MERIT tasks" -> "Where files are stored".
 */
import { Dirs } from 'react-native-file-access';

import { getStringHashCode } from '@app/shared/lib/utils/common';

// Folder (inside the documents folder) that holds all MERIT downloads.
export const MERIT_ROOT_DIR = 'merit';

// Turns a saved path into the full path on this phone, e.g.
// "merit/<item id>/1815549487.png" becomes
// "/var/mobile/.../Documents/merit/<item id>/1815549487.png".
export const toAbsolutePath = (relativePath: string) =>
  `${Dirs.DocumentDir}/${relativePath}`;

// The folder for one MERIT item's files, e.g. "merit/<item id>".
export const getItemDir = (itemId: string) => `${MERIT_ROOT_DIR}/${itemId}`;

// Pulls the file extension from a URL so the saved file keeps its type, e.g.
// "https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true"
// gives ".png". Returns "" if the URL has no extension.
const getExtension = (url: string): string => {
  const path = url.split(/[?#]/)[0];
  const lastSegment = path.substring(path.lastIndexOf('/') + 1);
  const match = /\.([a-zA-Z0-9]{1,5})$/.exec(lastSegment);
  return match ? `.${match[1].toLowerCase()}` : '';
};

/**
 * Picks where each URL is saved for an item, e.g.
 * "https://github.com/TwigAy-CMI/TestingLoadImages/blob/main/DotMask.png?raw=true"
 * is saved at "merit/<item id>/1815549487.png".
 *
 * Names come from a hash of the URL, so the same config always gives the same
 * paths: a re-download replaces the old copy instead of leaving a duplicate.
 *
 * The hash squeezes any URL into a number below about 2 billion, so two
 * different URLs can (very rarely) get the same number. If that happens, the
 * later one gets a suffix ("1815549487_1.png") so they never share a file.
 */
export const buildAssetPaths = (
  itemId: string,
  urls: string[],
): Map<string, string> => {
  const itemDir = getItemDir(itemId);
  const pathsByUrl = new Map<string, string>();
  const takenNames = new Set<string>();

  for (const url of urls) {
    if (pathsByUrl.has(url)) {
      continue;
    }

    const base = String(getStringHashCode(url));
    const extension = getExtension(url);

    let name = `${base}${extension}`;
    for (let suffix = 1; takenNames.has(name); suffix++) {
      name = `${base}_${suffix}${extension}`;
    }

    takenNames.add(name);
    pathsByUrl.set(url, `${itemDir}/${name}`);
  }

  return pathsByUrl;
};
