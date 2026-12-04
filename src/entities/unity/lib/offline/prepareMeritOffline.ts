/**
 * Runs right before a MERIT task opens and checks whether its files are on
 * the device: "ready" (send Unity the file list), "not-ready" (open Unity
 * without the list and, if online and the files aren't just outdated,
 * download in the background), or "skipped" if we can't tell what the task
 * needs.
 *
 * See unity/README.md, "Offline MERIT tasks" -> "When a task opens".
 */
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { isAppOnline } from '@app/shared/lib/utils/networkHelpers';

import {
  OfflineResourceLinks,
  buildOfflineResourceLinks,
} from './buildOfflineResourceLinks';
import { checkMeritOfflineReady } from './checkMeritOfflineReady';
import { IMeritOfflineRecord } from './IMeritOfflineRecord';
import { getDefaultMeritOfflineRecord } from './meritOfflineRecordInstance';
import { syncMeritOfflineAssets } from './syncMeritOfflineAssets';

export type MeritOfflinePreparation =
  // Every file is on the device; send these links to Unity.
  | { status: 'ready'; links: OfflineResourceLinks }
  // Some files are missing. Unity opens without the list and handles it:
  // it loads from the web, or shows its own error if offline.
  | { status: 'not-ready' }
  // We don't have what we need to check (no item id, config or applet
  // version), so open Unity the way it worked before offline support.
  | { status: 'skipped' };

export type PrepareMeritOfflineInput = {
  itemId: string | null | undefined;
  appletId: string;
  // The applet version from the cached applet details.
  appletVersion: string | null | undefined;
  // The Unity item's `config.file`, the same text sent to Unity.
  configText: string | null | undefined;
};

type Dependencies = {
  record: IMeritOfflineRecord;
  isOnline: () => Promise<boolean>;
};

export const prepareMeritOffline = async (
  input: PrepareMeritOfflineInput,
  dependencies: Dependencies = {
    record: getDefaultMeritOfflineRecord(),
    isOnline: isAppOnline,
  },
): Promise<MeritOfflinePreparation> => {
  const logger = getDefaultLogger();
  const { record, isOnline } = dependencies;
  const { itemId, appletId, appletVersion, configText } = input;

  // Without these we can't tell what the task needs or whether it's current.
  if (!itemId || !appletVersion || !configText) {
    const missing = [
      !itemId && 'item id',
      !appletVersion && 'applet version',
      !configText && 'config',
    ].filter(Boolean);
    logger.warn(`[prepareMeritOffline] Skipped: missing ${missing.join(', ')}`);
    return { status: 'skipped' };
  }

  const expected = { configText, appletVersion };

  // Usually refresh already downloaded everything.
  const check = await checkMeritOfflineReady(itemId, expected, record);
  if (check.ready) {
    return {
      status: 'ready',
      links: buildOfflineResourceLinks(check.entry),
    };
  }

  logger.log(
    `[prepareMeritOffline] Item ${itemId} not ready (${check.reason})`,
  );

  // Download what's missing in the background so the task is ready offline
  // next time. Unity doesn't wait for it: it loads from the web this time.
  // Not for "outdated": the files are for a different config or version, and
  // refresh keeps them current. A resumed activity runs an older config, and
  // downloading that would replace the current files.
  if (check.reason !== 'outdated' && (await isOnline())) {
    syncMeritOfflineAssets(
      appletId,
      [{ itemId, configText }],
      appletVersion,
      record,
    ).catch(error =>
      logger.warn(
        `[prepareMeritOffline] Background download failed for item ${itemId}: ${error}`,
      ),
    );
  }

  return { status: 'not-ready' };
};
