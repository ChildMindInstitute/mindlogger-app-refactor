/**
 * Finishes MERIT offline downloads that were cut short.
 *
 * Downloads start during an applet refresh and run in the background. If the
 * app is backgrounded (iOS suspends it within about a second) or killed before
 * they finish, the remaining items stay missing until the next refresh, and
 * opening one of those tasks offline fails with Unity's "Not All Resources
 * Could be Loaded". This walks every applet the app already has saved and
 * downloads whatever is missing. Items that are already downloaded are
 * skipped, so it's cheap to call often (app start, back to foreground, back
 * online).
 *
 * See unity/README.md, "Offline MERIT tasks" -> "Resuming downloads".
 */
import { QueryClient } from '@tanstack/react-query';

import {
  ActivityDto,
  ActivityResponse,
} from '@app/shared/api/services/IActivityService';
import {
  AppletDetailsResponse,
  AppletsResponse,
} from '@app/shared/api/services/IAppletService';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import {
  getActivityDetailsKey,
  getAppletDetailsKey,
  getAppletsKey,
  getDataFromQuery,
} from '@app/shared/lib/utils/reactQueryHelpers';

import { IMeritOfflineRecord } from './IMeritOfflineRecord';
import { getDefaultMeritOfflineRecord } from './meritOfflineRecordInstance';
import {
  collectMeritItems,
  syncMeritOfflineAssets,
} from './syncMeritOfflineAssets';

/**
 * Reads an applet's activities (with their items) from the query cache.
 * Activities that aren't cached are left out.
 */
export const getCachedActivities = (
  appletResponse: AppletDetailsResponse,
  queryClient: QueryClient,
): ActivityDto[] =>
  appletResponse.result.activities.flatMap(activityRecord => {
    const activityResponse = getDataFromQuery<ActivityResponse>(
      getActivityDetailsKey(activityRecord.id),
      queryClient,
    );
    return activityResponse ? [activityResponse.result] : [];
  });

// The pass that's running now, if any. Triggers often fire close together
// (e.g. back online and back to foreground at once), so a second call joins
// the running pass instead of starting another one.
let runningPass: Promise<void> | null = null;

const resumeAll = async (
  queryClient: QueryClient,
  record: IMeritOfflineRecord,
) => {
  const logger = getDefaultLogger();
  const applets =
    getDataFromQuery<AppletsResponse>(getAppletsKey(), queryClient)?.result ??
    [];

  for (const applet of applets) {
    const appletResponse = getDataFromQuery<AppletDetailsResponse>(
      getAppletDetailsKey(applet.id),
      queryClient,
    );
    if (!appletResponse) {
      continue;
    }

    const meritItems = collectMeritItems(
      getCachedActivities(appletResponse, queryClient),
    );
    if (!meritItems.length) {
      continue;
    }

    // One applet at a time, like the refresh. A failure is logged and the
    // next applet still runs.
    try {
      await syncMeritOfflineAssets(
        applet.id,
        meritItems,
        applet.version,
        record,
      );
    } catch (error) {
      logger.warn(
        `[resumeMeritOfflineDownloads] Failed for applet "${applet.displayName}|${applet.id}": ${error}`,
      );
    }
  }
};

/**
 * Downloads any MERIT files that are still missing for the applets in the
 * query cache. Safe to call while a refresh is downloading: items already
 * being downloaded are waited for, not fetched twice.
 */
export const resumeMeritOfflineDownloads = (
  queryClient: QueryClient,
  record: IMeritOfflineRecord = getDefaultMeritOfflineRecord(),
): Promise<void> => {
  if (!runningPass) {
    runningPass = resumeAll(queryClient, record).finally(() => {
      runningPass = null;
    });
  }
  return runningPass;
};
