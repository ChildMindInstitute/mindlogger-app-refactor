/**
 * Checks, right before a MERIT task opens, whether everything it needs is on
 * the device. This is a quick local check (no network): it compares the saved
 * entry with what the task expects and makes sure each file still exists,
 * since the OS or the user can delete files after they were downloaded.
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
 * `configText` is the Unity item's `config.file`, the same text sent to Unity.
 */
export const checkMeritOfflineReady = async (
  itemId: string,
  expected: { configText: string; appletVersion: string },
  record: IMeritOfflineRecord,
): Promise<MeritOfflineCheckResult> => {
  const entry = record.get(itemId);

  // Nothing saved for this item.
  if (!entry) {
    return { ready: false, reason: 'not-downloaded' };
  }

  // A download began but some files never arrived.
  if (!entry.complete) {
    return { ready: false, reason: 'incomplete' };
  }

  // The activity changed since we downloaded it.
  if (
    entry.configHash !== getMeritConfigHash(expected.configText) ||
    entry.appletVersion !== expected.appletVersion
  ) {
    return { ready: false, reason: 'outdated' };
  }

  // Make sure every file is still on disk. Several resources can share one
  // file, so check each path only once.
  const paths = [...new Set(entry.assets.map(asset => asset.relativePath))];
  const existence = await Promise.all(
    paths.map(path => FileSystem.exists(toAbsolutePath(path))),
  );

  if (existence.some(exists => !exists)) {
    return { ready: false, reason: 'missing-files' };
  }

  return { ready: true, entry };
};
