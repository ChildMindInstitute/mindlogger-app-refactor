import { getDefaultMediaFilesCleaner } from '@entities/activity/lib/services/mediaFilesCleanerInstance';
import { clearAllMeritOfflineData } from '@entities/unity/lib/offline/cleanupMeritOffline';
import { getDefaultMeritOfflineRecord } from '@entities/unity/lib/offline/meritOfflineRecordInstance';
import { getDefaultStorageInstanceManager } from '@shared/lib/storages/storageInstanceManagerInstance';

export const clearEntityRecordStorages = async () => {
  const activitiesStorage =
    getDefaultStorageInstanceManager().getActivityProgressStorage();

  const flowsStorage =
    getDefaultStorageInstanceManager().getFlowProgressStorage();

  activitiesStorage.getAllKeys().forEach(activityKey => {
    getDefaultMediaFilesCleaner().cleanUpByStorageKey(activityKey);
  });

  activitiesStorage.clearAll();

  flowsStorage.clearAll();

  // Delete downloaded MERIT offline files and their entries.
  await clearAllMeritOfflineData(getDefaultMeritOfflineRecord());
};
