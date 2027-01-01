import { getDefaultStorageInstanceManager } from '@app/shared/lib/storages/storageInstanceManagerInstance';

import { MeritOfflineRecord } from './MeritOfflineRecord';

let instance: ReturnType<typeof MeritOfflineRecord>;
export const getDefaultMeritOfflineRecord = () => {
  if (!instance) {
    instance = MeritOfflineRecord(
      getDefaultStorageInstanceManager().getMeritOfflineStorage(),
    );
  }
  return instance;
};
