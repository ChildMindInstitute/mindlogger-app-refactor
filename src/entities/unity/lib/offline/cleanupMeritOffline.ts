/**
 * Deletes MERIT offline files and entries that are no longer needed:
 *
 *   - unused files    -> after a re-download, files the new config doesn't use
 *   - removed items   -> a MERIT item deleted from an applet
 *   - removed applets -> an applet no longer in the user's list
 *   - everything      -> on logout
 *
 * Each item's files live in their own folder ("merit/<item id>/"), so removing
 * an item means deleting that folder and its entry.
 */
import { FileSystem } from 'react-native-file-access';

import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';

import { IMeritOfflineRecord } from './IMeritOfflineRecord';
import { MERIT_ROOT_DIR, getItemDir, toAbsolutePath } from './meritPaths';

// Deletes a folder that only holds files: empties it first, then removes it.
// Does nothing if the folder doesn't exist.
const removeFolder = async (absoluteDir: string) => {
  if (!(await FileSystem.isDir(absoluteDir))) {
    return;
  }

  const names = await FileSystem.ls(absoluteDir);
  await Promise.all(
    names.map(name => FileSystem.unlink(`${absoluteDir}/${name}`)),
  );
  await FileSystem.unlink(absoluteDir);
};

/**
 * Deletes files in an item's folder that aren't in `keepRelativePaths`, e.g.
 * images the old config used but the new one doesn't.
 */
export const removeUnusedMeritFiles = async (
  itemId: string,
  keepRelativePaths: string[],
) => {
  const itemDir = getItemDir(itemId);
  const absoluteDir = toAbsolutePath(itemDir);

  if (!(await FileSystem.isDir(absoluteDir))) {
    return;
  }

  const keep = new Set(keepRelativePaths);
  const names = await FileSystem.ls(absoluteDir);

  // Delete everything in the folder that isn't on the keep list.
  await Promise.all(
    names
      .filter(name => !keep.has(`${itemDir}/${name}`))
      .map(name => FileSystem.unlink(`${absoluteDir}/${name}`)),
  );
};

// Deletes one item's folder and its entry.
const removeMeritItem = async (itemId: string, record: IMeritOfflineRecord) => {
  await removeFolder(toAbsolutePath(getItemDir(itemId)));
  record.remove(itemId);
};

/**
 * Removes items saved for this applet that it no longer has, e.g. a MERIT item
 * an admin deleted. Only call this with fresh activity data, so a missing
 * cache entry is never mistaken for a deleted item.
 */
export const removeMissingMeritItems = async (
  appletId: string,
  currentItemIds: string[],
  record: IMeritOfflineRecord,
) => {
  const current = new Set(currentItemIds);

  // Items saved for this applet that aren't in it anymore.
  const staleItemIds = record
    .getItemIds()
    .filter(itemId => record.get(itemId)?.appletId === appletId)
    .filter(itemId => !current.has(itemId));

  for (const itemId of staleItemIds) {
    await removeMeritItem(itemId, record);
  }
};

/**
 * Removes items for applets that are no longer in the user's list.
 */
export const removeMissingMeritApplets = async (
  currentAppletIds: string[],
  record: IMeritOfflineRecord,
) => {
  const current = new Set(currentAppletIds);

  // Items whose applet isn't in the list anymore.
  const staleItemIds = record.getItemIds().filter(itemId => {
    const appletId = record.get(itemId)?.appletId;
    return !appletId || !current.has(appletId);
  });

  for (const itemId of staleItemIds) {
    await removeMeritItem(itemId, record);
  }
};

/**
 * Deletes every MERIT offline file and entry, e.g. on logout.
 */
export const clearAllMeritOfflineData = async (record: IMeritOfflineRecord) => {
  const rootDir = toAbsolutePath(MERIT_ROOT_DIR);

  try {
    // Delete each item's folder, then the root "merit/" folder.
    if (await FileSystem.isDir(rootDir)) {
      const itemDirs = await FileSystem.ls(rootDir);
      for (const name of itemDirs) {
        await removeFolder(`${rootDir}/${name}`);
      }
      await FileSystem.unlink(rootDir);
    }
  } catch (error) {
    getDefaultLogger().warn(
      `[clearAllMeritOfflineData] Failed to delete MERIT files: ${error}`,
    );
  }

  // Clear the entries even if deleting files failed, so nothing points at them.
  record.clear();
};
