/**
 * Downloads everything a MERIT task needs to run offline: its config file and
 * every image/audio file the config points to.
 *
 * Step 1: download the config (always fresh, since it decides what else we
 *         need).
 * Step 2: parse it into the list of files to download.
 * Step 3: download the files in groups of 4, skipping any already on disk.
 *
 * Safe to interrupt: files that finished stay on disk, so the next run only
 * fetches what's missing.
 */
import { FileSystem } from 'react-native-file-access';

import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { chunkArray } from '@app/shared/lib/utils/common';

import { downloadFile } from './downloadFile';
import {
  MERIT_ROOT_DIR,
  buildAssetPaths,
  getConfigPath,
  getItemDir,
  toAbsolutePath,
} from './meritPaths';
import { MeritConfigAsset, parseMeritConfig } from './parseMeritConfig';

// How many files download at the same time.
const DOWNLOAD_GROUP_SIZE = 4;

// A parsed asset plus where its file was saved.
export type DownloadedMeritAsset = MeritConfigAsset & {
  // Relative to the documents folder, e.g. "merit/<item id>/1815549487.png".
  relativePath: string;
};

export type DownloadMeritTaskResult = {
  // Where the config was saved, e.g. "merit/<item id>/config.json".
  configRelativePath: string;
  // One entry per file, e.g. { resourceSetName: "Maske", resourceName:
  // "0 New Mask", kind: "image", relativePath:
  // "merit/<item id>/1815549487.png", ... }.
  assets: DownloadedMeritAsset[];
};

type DownloadMeritTaskOptions = {
  // Called after each file is saved (or found already on disk), so the caller
  // can record progress as it goes.
  onAssetSaved?: (asset: DownloadedMeritAsset) => void;
};

// Creates the folder if it doesn't exist yet.
const ensureDir = async (absoluteDir: string) => {
  if (!(await FileSystem.isDir(absoluteDir))) {
    await FileSystem.mkdir(absoluteDir);
  }
};

/**
 * Downloads a MERIT item's config and every file it references. Throws if the
 * config can't be downloaded or parsed, or if any file still fails after its
 * retries.
 */
export const downloadMeritTask = async (
  itemId: string,
  configUrl: string,
  options: DownloadMeritTaskOptions = {},
): Promise<DownloadMeritTaskResult> => {
  const logger = getDefaultLogger();

  // Make sure "merit/" and "merit/<item id>/" exist before saving into them.
  await ensureDir(toAbsolutePath(MERIT_ROOT_DIR));
  await ensureDir(toAbsolutePath(getItemDir(itemId)));

  // Step 1: download the config to "merit/<item id>/config.json".
  const configRelativePath = getConfigPath(itemId);
  await downloadFile(configUrl, toAbsolutePath(configRelativePath));

  // Step 2: read the config back and get the list of files it needs.
  const configText = await FileSystem.readFile(
    toAbsolutePath(configRelativePath),
    'utf8',
  );
  const parsedAssets = parseMeritConfig(configText);

  // Several resources can share one URL (e.g. the same arrow image in two
  // sets), so drop duplicates and download each URL only once.
  const uniqueUrls = [...new Set(parsedAssets.map(asset => asset.url))];

  // Decide where each URL gets saved.
  const pathsByUrl = buildAssetPaths(itemId, uniqueUrls);

  // Looks up where a URL is saved. Every URL has a path, so a miss is a bug.
  const pathFor = (url: string): string => {
    const path = pathsByUrl.get(url);
    if (!path) {
      throw new Error(`[downloadMeritTask] No saved path for ${url}`);
    }
    return path;
  };

  // Attaches the saved path to a parsed asset.
  const withPath = (asset: MeritConfigAsset): DownloadedMeritAsset => ({
    ...asset,
    relativePath: pathFor(asset.url),
  });

  // Downloads one URL, then reports every resource that uses it.
  const saveUrl = async (url: string) => {
    const absolutePath = toAbsolutePath(pathFor(url));

    // Skip the download if a previous run already saved this file.
    if (!(await FileSystem.exists(absolutePath))) {
      await downloadFile(url, absolutePath);
    }

    // Let the caller record each resource that uses this file.
    parsedAssets
      .filter(asset => asset.url === url)
      .forEach(asset => options.onAssetSaved?.(withPath(asset)));
  };

  // Step 3: download the files in groups, e.g. 10 URLs become groups of
  // 4, 4 and 2. Each group finishes (pass or fail) before the next starts.
  const errors: unknown[] = [];
  for (const group of chunkArray(uniqueUrls, DOWNLOAD_GROUP_SIZE)) {
    const results = await Promise.allSettled(group.map(saveUrl));

    // Keep track of any that failed; the rest stay saved on disk.
    results.forEach(result => {
      if (result.status === 'rejected') {
        errors.push(result.reason);
      }
    });
  }

  // If anything failed, log each error and fail the whole task. The next run
  // will only retry the missing files.
  if (errors.length > 0) {
    errors.forEach(error => logger.warn(String(error)));
    throw new Error(
      `[downloadMeritTask] ${errors.length} of ${uniqueUrls.length} files failed to download for item ${itemId}`,
    );
  }

  logger.log(
    `[downloadMeritTask] Downloaded ${uniqueUrls.length} files for item ${itemId}`,
  );

  // Everything downloaded: return the config path and every file's path.
  return {
    configRelativePath,
    assets: parsedAssets.map(withPath),
  };
};
