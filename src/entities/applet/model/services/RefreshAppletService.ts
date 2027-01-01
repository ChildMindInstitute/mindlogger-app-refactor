import { CacheManager } from '@georstat/react-native-image-cache';
import { QueryClient } from '@tanstack/react-query';
import { AxiosResponse } from 'axios';

import { removeMissingMeritItems } from '@app/entities/unity/lib/offline/cleanupMeritOffline';
import { getDefaultMeritOfflineRecord } from '@app/entities/unity/lib/offline/meritOfflineRecordInstance';
import {
  collectMeritItems,
  syncMeritOfflineAssets,
} from '@app/entities/unity/lib/offline/syncMeritOfflineAssets';
import {
  ActivityDto,
  ActivityResponse,
} from '@app/shared/api/services/IActivityService';
import {
  AppletAssignmentsResponse,
  AppletDetailsResponse,
  AppletDto,
  IAppletService,
} from '@app/shared/api/services/IAppletService';
import {
  AppletEventsResponse,
  IEventsService,
} from '@app/shared/api/services/IEventsService';
import { toAxiosResponse } from '@app/shared/api/utils';
import { ILogger } from '@app/shared/lib/types/logger';
import { ImageUrl } from '@app/shared/lib/types/url';
import {
  getActivityDetailsKey,
  getAppletBaseInfoKey,
  getAppletDetailsKey,
  getAssignmentsKey,
  getDataFromQuery,
  getEventsKey,
} from '@app/shared/lib/utils/reactQueryHelpers';
import { IAppletProgressSyncService } from '@entities/applet/model/services/IAppletProgressSyncService';
import { CollectRemoteCompletionsResult } from '@entities/applet/model/services/IProgressDataCollector';
import { IRefreshAppletService } from '@entities/applet/model/services/IRefreshAppletService';
import {
  CollectAllAppletAssignmentsResult,
  CollectAllAppletEventsResult,
  CollectAppletInternalsResult,
  IRefreshDataCollector,
} from '@entities/applet/model/services/IRefreshDataCollector';

import { RefreshDataCollector } from './RefreshDataCollector';
import { RefreshOptimization } from './RefreshOptimization';

/**
 * Marks an applet's base info as out of date after a refresh, so it's
 * fetched again the next time the applet is opened online (M2-8151).
 *
 * It's kept rather than deleted: deleting it meant an applet couldn't be
 * opened offline until it had been opened online again, because the
 * activity list waits for this data (M2-11274).
 */
const markAppletBaseInfoStale = (queryClient: QueryClient, appletId: string) =>
  queryClient.invalidateQueries({
    exact: true,
    queryKey: getAppletBaseInfoKey(appletId),
  });

export class RefreshAppletService implements IRefreshAppletService {
  private queryClient: QueryClient;
  private logger: ILogger;
  private showWrongUrlLogs: boolean;
  private refreshDataCollector: IRefreshDataCollector;
  private appletProgressSyncService: IAppletProgressSyncService;
  private appletService: IAppletService;

  constructor(
    queryClient: QueryClient,
    logger: ILogger,
    appletProgressSyncService: IAppletProgressSyncService,
    appletService: IAppletService,
    eventsService: IEventsService,
  ) {
    this.queryClient = queryClient;
    this.logger = logger;
    this.showWrongUrlLogs = false;
    this.refreshDataCollector = new RefreshDataCollector(
      logger,
      appletService,
      eventsService,
    );
    this.appletProgressSyncService = appletProgressSyncService;
    this.appletService = appletService;
  }

  private isUrlValid = (url: string): boolean => {
    return url.includes('www') || url.includes('http');
  };

  private cacheImages(urls: ImageUrl[]) {
    for (const url of urls) {
      try {
        if (!this.isUrlValid(url)) {
          continue;
        }
        CacheManager.prefetch(url);
      } catch (err) {
        this.showWrongUrlLogs &&
          this.logger.info(
            '[RefreshService.cacheImages] Ignored due to error: url: ' + url,
          );
      }
    }
  }

  private resetAppletBaseInfoQuery(appletId: string) {
    // Fire and forget: this only flags the data. If the applet screen is open
    // it refetches in the background; nothing here needs to wait for that.
    markAppletBaseInfoStale(this.queryClient, appletId).catch(error =>
      this.logger.warn(
        `[RefreshAppletService.resetAppletBaseInfoQuery]: Failed for applet ${appletId}: ${error}`,
      ),
    );
  }

  // Fetches an applet's base info in the background and saves it where the
  // applet screen reads it (useBaseInfo), so the applet can open offline even
  // if it was never opened online. The refresh doesn't wait for it. If the
  // fetch fails, any saved copy is kept but marked out of date, as before.
  private fetchAppletBaseInfoInBackground(appletId: string) {
    this.appletService
      .getAppletBaseInfo({ appletId })
      .then(response => {
        this.queryClient.setQueryData(getAppletBaseInfoKey(appletId), response);
      })
      .catch(error => {
        this.logger.warn(
          `[RefreshAppletService.fetchAppletBaseInfoInBackground]: Failed for applet ${appletId}: ${error}`,
        );
        this.resetAppletBaseInfoQuery(appletId);
      });
  }

  private resetAppletDetailsQuery(appletId: string) {
    this.queryClient.removeQueries({
      exact: true,
      queryKey: getAppletDetailsKey(appletId),
    });
  }

  private resetActivityDetailsQuery(activityId: string) {
    this.queryClient.removeQueries({
      exact: true,
      queryKey: getActivityDetailsKey(activityId),
    });
  }

  // Starts downloading MERIT offline files in the background. The refresh
  // doesn't wait for it; failures are logged and retried next refresh.
  //
  // `activitiesAreFresh` is true only when the activities just came from the
  // server. Only then do we delete saved MERIT items the applet no longer has,
  // so a gap in cached data is never mistaken for a deleted item.
  private syncMeritOfflineAssets(
    appletDto: AppletDto,
    activities: ActivityDto[],
    activitiesAreFresh: boolean,
  ) {
    const meritItems = collectMeritItems(activities);
    const record = getDefaultMeritOfflineRecord();

    const run = async () => {
      // Delete saved items this applet no longer has.
      if (activitiesAreFresh) {
        await removeMissingMeritItems(
          appletDto.id,
          meritItems.map(item => item.itemId),
          record,
        );
      }

      // Download whatever is missing or out of date.
      if (meritItems.length > 0) {
        await syncMeritOfflineAssets(
          appletDto.id,
          meritItems,
          appletDto.version,
          record,
        );
      }
    };

    run().catch(error =>
      this.logger.warn(
        `[RefreshAppletService.syncMeritOfflineAssets]: Failed for applet "${appletDto.displayName}|${appletDto.id}": ${error}`,
      ),
    );
  }

  // Reads an applet's activities (with their items) from the query cache.
  private getCachedActivities(
    appletResponse: AppletDetailsResponse,
  ): ActivityDto[] {
    return appletResponse.result.activities.flatMap(activityRecord => {
      const activityResponse = getDataFromQuery<ActivityResponse>(
        getActivityDetailsKey(activityRecord.id),
        this.queryClient,
      );
      return activityResponse ? [activityResponse.result] : [];
    });
  }

  private refreshEvents(
    appletId: string,
    eventsResponse: AxiosResponse<AppletEventsResponse>,
  ) {
    const eventsKey = getEventsKey(appletId);
    this.queryClient.setQueryData(eventsKey, eventsResponse);
  }

  private refreshAssignments(
    appletId: string,
    assignmentsResponse: AxiosResponse<AppletAssignmentsResponse>,
  ) {
    const assignmentsKey = getAssignmentsKey(appletId);
    this.queryClient.setQueryData(assignmentsKey, assignmentsResponse);
  }

  private refreshAppletCaches(
    appletInternalDtos: CollectAppletInternalsResult,
  ) {
    // The applet changed, so get its base info fresh (M2-8151).
    this.fetchAppletBaseInfoInBackground(appletInternalDtos.appletId);
    this.resetAppletDetailsQuery(appletInternalDtos.appletId);

    for (const activityDto of appletInternalDtos.activities) {
      this.resetActivityDetailsQuery(activityDto.id);

      const activityKey = getActivityDetailsKey(activityDto.id);

      this.queryClient.setQueryData(
        activityKey,
        toAxiosResponse({
          result: activityDto,
        }),
      );
    }

    const appletDetailsKey = getAppletDetailsKey(appletInternalDtos.appletId);

    this.queryClient.setQueryData(
      appletDetailsKey,
      toAxiosResponse({
        result: appletInternalDtos.appletDetails,
        respondentMeta: appletInternalDtos.respondentMeta,
      }),
    );

    this.cacheImages(appletInternalDtos.imageUrls);
  }

  private async fullRefresh(
    appletDto: AppletDto,
    allAppletEvents: CollectAllAppletEventsResult,
    allAppletAssignments: CollectAllAppletAssignmentsResult,
    appletRemoteCompletions: CollectRemoteCompletionsResult,
  ) {
    const appletInternalDtos: CollectAppletInternalsResult =
      await this.refreshDataCollector.collectAppletInternals(appletDto);

    this.refreshAppletCaches(appletInternalDtos);
    this.syncMeritOfflineAssets(appletDto, appletInternalDtos.activities, true);
    this.logger.log(
      `[RefreshAppletService.fullRefresh]: Applet "${appletDto.displayName}|${appletDto.id}" refreshed successfully`,
    );

    const assignmentsResponse =
      allAppletAssignments.appletAssignments[appletDto.id];
    if (!assignmentsResponse) {
      throw new Error('assignmentsResponse is missed');
    }

    this.refreshAssignments(appletDto.id, assignmentsResponse);

    const eventsResponse = allAppletEvents.appletEvents[appletDto.id];
    if (!eventsResponse) {
      throw new Error('eventsResponse is missed');
    }

    this.refreshEvents(appletDto.id, eventsResponse);

    const appletCompletions =
      appletRemoteCompletions.appletEntities[appletDto.id];
    if (!appletCompletions) {
      this.logger.warn(
        `[RefreshAppletService.fullRefresh]: appletCompletions is missed, applet: ${appletDto.displayName}|${appletDto.id}`,
      );
      return;
    }

    await this.appletProgressSyncService.sync(
      appletInternalDtos.appletDetails,
      appletCompletions,
    );
  }

  private async partialRefresh(
    appletDto: AppletDto,
    allAppletEvents: CollectAllAppletEventsResult,
    allAppletAssignments: CollectAllAppletAssignmentsResult,
    appletRemoteCompletions: CollectRemoteCompletionsResult,
  ) {
    this.logger.log(
      `[RefreshAppletService.partialRefresh]: Skip refresh for Applet "${appletDto.displayName}|${appletDto.id}" as to versions are the same`,
    );

    // Keep a saved copy, marked out of date (M2-8151). Fetch one if there's
    // none, e.g. the applet hasn't been opened since login, or an older app
    // version deleted it on refresh.
    if (
      getDataFromQuery(getAppletBaseInfoKey(appletDto.id), this.queryClient)
    ) {
      this.resetAppletBaseInfoQuery(appletDto.id);
    } else {
      this.fetchAppletBaseInfoInBackground(appletDto.id);
    }

    const assignmentsResponse =
      allAppletAssignments.appletAssignments[appletDto.id];
    if (!assignmentsResponse) {
      throw new Error('assignmentsResponse is missed');
    }

    this.refreshAssignments(appletDto.id, assignmentsResponse);

    const eventsResponse = allAppletEvents.appletEvents[appletDto.id];
    if (!eventsResponse) {
      throw new Error('eventsResponse is missed');
    }

    this.refreshEvents(appletDto.id, eventsResponse);

    const appletResponse = getDataFromQuery<AppletDetailsResponse>(
      getAppletDetailsKey(appletDto.id),
      this.queryClient,
    );

    // The version didn't change, but a previous MERIT download may have
    // failed, so check again using the cached activities.
    if (appletResponse) {
      this.syncMeritOfflineAssets(
        appletDto,
        this.getCachedActivities(appletResponse),
        false,
      );
    }

    const appletCompletions =
      appletRemoteCompletions.appletEntities[appletDto.id];
    if (!appletCompletions) {
      this.logger.warn(
        `[RefreshAppletService.partialRefresh]: appletCompletions is missed, applet: ${appletDto.displayName}|${appletDto.id}`,
      );
      return;
    }

    if (!appletResponse) {
      this.logger.warn(
        `[RefreshAppletService.partialRefresh]: appletResponse is missed, applet: ${appletDto.displayName}|${appletDto.id}`,
      );
      return;
    }

    await this.appletProgressSyncService.sync(
      appletResponse.result,
      appletCompletions,
    );
  }

  // Cached details may be stale if an earlier refresh failed mid-way
  private isAppletDataUpToDate(appletDto: AppletDto): boolean {
    const appletResponse = getDataFromQuery<AppletDetailsResponse>(
      getAppletDetailsKey(appletDto.id),
      this.queryClient,
    );
    return appletResponse?.result.version === appletDto.version;
  }

  public async refreshApplet(
    appletDto: AppletDto,
    allAppletEvents: CollectAllAppletEventsResult,
    allAppletAssignments: CollectAllAppletAssignmentsResult,
    appletRemoteCompletions: CollectRemoteCompletionsResult,
    optimization: RefreshOptimization,
  ) {
    if (
      optimization.shouldBeFullyUpdated(appletDto) ||
      !this.isAppletDataUpToDate(appletDto)
    ) {
      await this.fullRefresh(
        appletDto,
        allAppletEvents,
        allAppletAssignments,
        appletRemoteCompletions,
      );
    } else {
      await this.partialRefresh(
        appletDto,
        allAppletEvents,
        allAppletAssignments,
        appletRemoteCompletions,
      );
    }
  }
}
