/**
 * Brings each MERIT item's offline files up to date. Called from applet
 * refresh, in the background, so the refresh itself never waits on it.
 *
 * For each MERIT item:
 *   - already downloaded, same config URL and applet version -> skip
 *   - otherwise -> download its config and files, recording each file as it
 *     finishes, then mark it complete
 *
 * A failed download is logged and left incomplete; the next refresh tries
 * again, and only fetches the files that are still missing.
 */
import { ActivityDto } from '@app/shared/api/services/IActivityService';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';

import { downloadMeritTask } from './downloadMeritTask';
import { IMeritOfflineRecord } from './IMeritOfflineRecord';
import { getDefaultMeritOfflineRecord } from './meritOfflineRecordInstance';

// A MERIT item and where its config lives.
export type MeritItemSource = {
  itemId: string;
  configUrl: string;
};

// Items being downloaded right now. If two refreshes overlap, the second one
// skips these instead of downloading the same files twice.
const inFlightItemIds = new Set<string>();

// Finds every MERIT (Unity) item in the given activities.
export const collectMeritItems = (
  activities: ActivityDto[],
): MeritItemSource[] =>
  activities.flatMap(activity =>
    activity.items.flatMap(item =>
      item.responseType === 'unity' && item.config.file
        ? [{ itemId: item.id, configUrl: item.config.file }]
        : [],
    ),
  );

// True if the saved download is finished and matches the current config URL
// and applet version, so there's nothing to do.
const isUpToDate = (
  record: IMeritOfflineRecord,
  source: MeritItemSource,
  appletVersion: string,
) => {
  const entry = record.get(source.itemId);
  return (
    !!entry &&
    entry.complete &&
    entry.configUrl === source.configUrl &&
    entry.appletVersion === appletVersion
  );
};

/**
 * Downloads whatever is missing or out of date for the given MERIT items.
 * Items are handled one at a time (each already downloads 4 files at once).
 * Never throws: failures are logged and retried on the next refresh.
 */
export const syncMeritOfflineAssets = async (
  items: MeritItemSource[],
  appletVersion: string,
  record: IMeritOfflineRecord = getDefaultMeritOfflineRecord(),
) => {
  const logger = getDefaultLogger();

  for (const source of items) {
    const { itemId, configUrl } = source;

    // Nothing to do if it's already downloaded and current.
    if (isUpToDate(record, source, appletVersion)) {
      continue;
    }

    // Another refresh is already downloading this item.
    if (inFlightItemIds.has(itemId)) {
      continue;
    }

    inFlightItemIds.add(itemId);

    try {
      // Start a fresh entry, record each file as it lands, then mark it done.
      record.start(itemId, { configUrl, appletVersion });

      await downloadMeritTask(itemId, configUrl, {
        onAssetSaved: asset => record.addAsset(itemId, asset),
      });

      record.markComplete(itemId);
    } catch (error) {
      // Left incomplete, so the next refresh tries again.
      logger.warn(
        `[syncMeritOfflineAssets] Download failed for item ${itemId}: ${error}`,
      );
    } finally {
      inFlightItemIds.delete(itemId);
    }
  }
};
