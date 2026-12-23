/**
 * Downloads one URL to a path on the device, retrying if it fails.
 *
 * The file is written to a temporary name first (e.g.
 * "1815549487.png.download") and only renamed to its real name once it's
 * complete. So if a file exists at its real path, it's a whole file, never a
 * half-finished one.
 */
import { FileSystem } from 'react-native-file-access';

import { wait } from '@app/shared/lib/utils/common';

// Each file gets this many tries before we give up on it.
const MAX_ATTEMPTS = 3;

// Wait between tries; grows with each attempt (1s, then 2s).
const RETRY_DELAY_MS = 1000;

/**
 * Saves `url` to `absolutePath`, replacing any file already there. Throws if
 * every attempt fails.
 */
export const downloadFile = async (url: string, absolutePath: string) => {
  const tempPath = `${absolutePath}.download`;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await FileSystem.fetch(url, { path: tempPath });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      // Download finished: move it into place.
      if (await FileSystem.exists(absolutePath)) {
        await FileSystem.unlink(absolutePath);
      }
      await FileSystem.mv(tempPath, absolutePath);
      return;
    } catch (error) {
      // Throw away the partial file before trying again.
      await FileSystem.unlink(tempPath).catch(() => {});

      if (attempt === MAX_ATTEMPTS) {
        throw new Error(
          `[downloadFile] Failed to download ${url} after ${MAX_ATTEMPTS} attempts: ${error}`,
        );
      }

      await wait(RETRY_DELAY_MS * attempt);
    }
  }
};
