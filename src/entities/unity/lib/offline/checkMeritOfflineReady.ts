/**
 * Checks, right before a MERIT task opens, whether every file its config needs
 * is on the device. It doesn't read the config's file list again (the config
 * is a few hundred KB); it checks the saved download record in four steps:
 *
 * 1. Is there a record for this task?           no -> "not-downloaded"
 * 2. Did that download finish? ("complete" is
 *    only set once every file downloaded)       no -> "incomplete"
 * 3. Was it made from this exact config and
 *    applet version? (fingerprint + version)    no -> "outdated"
 * 4. Are the recorded files still on the phone?  no -> "missing-files"
 *
 * Steps 2 and 3 together prove every file in the current config was
 * downloaded; step 4 catches files deleted afterwards. If all pass, it returns
 * the record so the file list for Unity can be built from it. No network.
 */
import { FileSystem } from 'react-native-file-access';

import { IMeritOfflineRecord, MeritOfflineEntry } from './IMeritOfflineRecord';
import { getMeritConfigHash } from './MeritOfflineRecord';
import { toAbsolutePath } from './meritPaths';

// Why a task isn't ready to run offline.
export type MeritOfflineNotReadyReason =
  // Never downloaded.
  | 'not-downloaded'
  // A download started but didn't finish.
  | 'incomplete'
  // Downloaded for an older config or applet version.
  | 'outdated'
  // Marked complete, but a file is no longer on disk.
  | 'missing-files';

export type MeritOfflineCheckResult =
  | { ready: true; entry: MeritOfflineEntry }
  | { ready: false; reason: MeritOfflineNotReadyReason };

/**
 * Returns the saved entry if the task can run offline, or why it can't.
 * `configText` is the config Unity will load (a resumed activity's may be
 * older than the current version); `appletVersion` is from the cached applet
 * details.
 */
export const checkMeritOfflineReady = async (
  itemId: string,
  expected: { configText: string; appletVersion: string },
  record: IMeritOfflineRecord,
): Promise<MeritOfflineCheckResult> => {
  const entry = record.get(itemId);

  // Step 1: nothing saved for this item.
  if (!entry) {
    return { ready: false, reason: 'not-downloaded' };
  }

  // Step 2: a download began but some files never arrived.
  if (!entry.complete) {
    return { ready: false, reason: 'incomplete' };
  }

  // Step 3: the files are for a different config or applet version, e.g.
  // the applet changed since we downloaded, or a resumed activity runs an
  // older config than the files were downloaded for.
  if (
    entry.configHash !== getMeritConfigHash(expected.configText) ||
    entry.appletVersion !== expected.appletVersion
  ) {
    return { ready: false, reason: 'outdated' };
  }

  // Step 4: make sure every file is still on disk. Several resources can
  // share one file, so check each path only once.
  const paths = [...new Set(entry.assets.map(asset => asset.relativePath))];
  const existence = await Promise.all(
    paths.map(path => FileSystem.exists(toAbsolutePath(path))),
  );

  if (existence.some(exists => !exists)) {
    return { ready: false, reason: 'missing-files' };
  }

  return { ready: true, entry };
};
