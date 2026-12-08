/**
 * Brings each MERIT item's offline files up to date. Called from applet
 * refresh, in the background, so the refresh itself never waits on it.
 *
 * For each MERIT item:
 *   - ready (checkMeritOfflineReady: complete, same config and applet version,
 *     files on disk) -> skip
 *   - otherwise -> download its files, recording each one as it finishes,
 *     then mark it complete and delete files an older config used that this
 *     one doesn't
 *
 * A failed download is logged and left incomplete; the next refresh downloads
 * the whole item again. Files deleted from a finished download are fetched
 * again the same way.
 */
import { ActivityDto } from '@app/shared/api/services/IActivityService';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { ILogger } from '@app/shared/lib/types/logger';

import { checkMeritOfflineReady } from './checkMeritOfflineReady';
import { removeUnusedMeritFiles } from './cleanupMeritOffline';
import { downloadMeritTask } from './downloadMeritTask';
import { IMeritOfflineRecord, MeritOfflineSource } from './IMeritOfflineRecord';
import { getMeritConfigHash } from './MeritOfflineRecord';
import { getDefaultMeritOfflineRecord } from './meritOfflineRecordInstance';

// A MERIT item and its config text (the Unity item's `config.file`).
export type MeritItemSource = {
  itemId: string;
  configText: string;
};

// Downloads running right now, by item id. If a second sync asks for the same
// item (two refreshes overlap, or a task opens mid-refresh), it waits for the
// running download instead of downloading the same files twice.
const inFlightDownloads = new Map<string, Promise<void>>();

// Finds every MERIT (Unity) item in the given activities.
export const collectMeritItems = (
  activities: ActivityDto[],
): MeritItemSource[] =>
  activities.flatMap(activity =>
    activity.items.flatMap(item =>
      item.responseType === 'unity' && item.config.file
        ? [{ itemId: item.id, configText: item.config.file }]
        : [],
    ),
  );

// Downloads one item's files and records the result. Never throws.
const downloadItem = async (
  record: IMeritOfflineRecord,
  itemId: string,
  configText: string,
  source: MeritOfflineSource,
  logger: ILogger,
) => {
  try {
    // Start a fresh entry, record each file as it lands, then mark it done.
    record.start(itemId, source);

    const result = await downloadMeritTask(itemId, configText, {
      onAssetSaved: asset => record.addAsset(itemId, asset),
    });

    record.markComplete(itemId);

    // Delete files from an older config that this one doesn't use. A failure
    // here doesn't affect the download, so just log it.
    const keepPaths = result.assets.map(asset => asset.relativePath);
    await removeUnusedMeritFiles(itemId, keepPaths).catch(error =>
      logger.warn(
        `[syncMeritOfflineAssets] Failed to remove unused files for item ${itemId}: ${error}`,
      ),
    );
  } catch (error) {
    // Left incomplete, so the next refresh tries again.
    logger.warn(
      `[syncMeritOfflineAssets] Download failed for item ${itemId}: ${error}`,
    );
  }
};

/**
 * Downloads whatever is missing or out of date for the given MERIT items.
 * Items are handled one at a time (each already downloads 4 files at once).
 * Never throws: failures are logged and retried on the next refresh.
 */
export const syncMeritOfflineAssets = async (
  appletId: string,
  items: MeritItemSource[],
  appletVersion: string,
  record: IMeritOfflineRecord = getDefaultMeritOfflineRecord(),
) => {
  const logger = getDefaultLogger();

  for (const { itemId, configText } of items) {
    // Wait for any download of this item that's already running, then check
    // whether one is still needed (the running one may have been for an older
    // applet version). The check reads the disk, so another sync could start
    // this item meanwhile: only decide once nothing is running.
    let isReady = false;
    for (;;) {
      const running = inFlightDownloads.get(itemId);
      if (running) {
        await running;
        continue;
      }
      const check = await checkMeritOfflineReady(
        itemId,
        { configText, appletVersion },
        record,
      );
      if (!inFlightDownloads.has(itemId)) {
        isReady = check.ready;
        break;
      }
    }

    // Nothing to do if it's already downloaded, current and on disk.
    if (isReady) {
      continue;
    }

    const download = downloadItem(
      record,
      itemId,
      configText,
      { appletId, configHash: getMeritConfigHash(configText), appletVersion },
      logger,
    ).finally(() => inFlightDownloads.delete(itemId));

    inFlightDownloads.set(itemId, download);
    await download;
  }
};
