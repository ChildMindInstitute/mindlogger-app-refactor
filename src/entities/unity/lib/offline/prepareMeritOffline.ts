/**
 * Runs right before a MERIT task opens and makes sure its files are on the
 * device, so Unity never has to download anything.
 *
 *   files ready                  -> "ready", with the links to send Unity
 *   not ready, online            -> download now, then check again
 *   not ready, offline           -> "unavailable" (show the error modal)
 *   missing item id or version   -> "skipped" (open Unity as before)
 *
 * Normally refresh has already downloaded everything and this is a quick local
 * check. It only downloads when files are missing or out of date, e.g. the app
 * was closed mid-download.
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
  // Files are missing and we can't download them (offline, or it failed).
  | { status: 'unavailable' }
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
    logger.warn(
      `[prepareMeritOffline] Skipped: missing ${!itemId ? 'item id' : !appletVersion ? 'applet version' : 'config'}`,
    );
    return { status: 'skipped' };
  }

  const expected = { configText, appletVersion };

  // Usually refresh already downloaded everything.
  const firstCheck = await checkMeritOfflineReady(itemId, expected, record);
  if (firstCheck.ready) {
    return {
      status: 'ready',
      links: buildOfflineResourceLinks(firstCheck.entry),
    };
  }

  logger.log(
    `[prepareMeritOffline] Item ${itemId} not ready (${firstCheck.reason})`,
  );

  // Offline: nothing we can do, Unity would have nothing to load.
  if (!(await isOnline())) {
    return { status: 'unavailable' };
  }

  // Files were deleted from a finished download. Forget the entry so the sync
  // below doesn't think it's up to date; files still on disk are reused.
  if (firstCheck.reason === 'missing-files') {
    record.remove(itemId);
  }

  // Online: download what's missing now, then check again.
  await syncMeritOfflineAssets(
    appletId,
    [{ itemId, configText }],
    appletVersion,
    record,
  );

  const secondCheck = await checkMeritOfflineReady(itemId, expected, record);
  if (secondCheck.ready) {
    return {
      status: 'ready',
      links: buildOfflineResourceLinks(secondCheck.entry),
    };
  }

  logger.warn(
    `[prepareMeritOffline] Item ${itemId} still not ready after download (${secondCheck.reason})`,
  );
  return { status: 'unavailable' };
};
