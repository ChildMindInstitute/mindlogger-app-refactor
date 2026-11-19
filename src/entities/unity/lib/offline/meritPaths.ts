/**
 * Where MERIT offline files live on the device.
 *
 * Files go in the app's documents folder (not the cache folder, which iOS can
 * clear at any time), one folder per MERIT item:
 *
 *   <documents>/merit/<item id>/config.json
 *   <documents>/merit/<item id>/<hash of url>.png
 *   <documents>/merit/<item id>/<hash of url>.mp3
 *
 * We store paths relative to the documents folder (e.g.
 * "merit/<item id>/1815549487.png") and only turn them into full paths when
 * needed, because on iOS the documents folder's full path can change when the
 * app updates.
 */
import { Dirs } from 'react-native-file-access';

import { getStringHashCode } from '@app/shared/lib/utils/common';

// Folder (inside the documents folder) that holds all MERIT downloads.
export const MERIT_ROOT_DIR = 'merit';

const CONFIG_FILE_NAME = 'config.json';

// Turns a saved path into the full path on this phone, e.g.
// "merit/<item id>/1815549487.png" becomes
// "/var/mobile/.../Documents/merit/<item id>/1815549487.png".
export const toAbsolutePath = (relativePath: string) =>
  `${Dirs.DocumentDir}/${relativePath}`;

// The folder for one MERIT item's files, e.g. "merit/<item id>".
export const getItemDir = (itemId: string) => `${MERIT_ROOT_DIR}/${itemId}`;

// Where an item's config file is saved, e.g. "merit/<item id>/config.json".
export const getConfigPath = (itemId: string) =>
  `${getItemDir(itemId)}/${CONFIG_FILE_NAME}`;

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
 * paths. That's what lets an interrupted download pick up where it left off.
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
