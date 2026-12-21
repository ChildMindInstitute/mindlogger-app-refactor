import { clearAllMeritOfflineData } from '@entities/unity/lib/offline/cleanupMeritOffline';

import { clearEntityRecordStorages } from '../clearEntityRecordStorages';

// clearEntityRecordStorages runs when a different user logs in. These tests
// check it also wipes the previous user's MERIT offline files.

const mockMeritRecord = { name: 'merit-offline-record' };

const mockStorage = () => ({
  getAllKeys: jest.fn(() => ['progress-key']),
  clearAll: jest.fn(),
});
const mockActivityStorage = mockStorage();
const mockFlowStorage = mockStorage();
const mockCleanUpByStorageKey = jest.fn();

jest.mock('@shared/lib/storages/storageInstanceManagerInstance', () => ({
  getDefaultStorageInstanceManager: () => ({
    getActivityProgressStorage: () => mockActivityStorage,
    getFlowProgressStorage: () => mockFlowStorage,
  }),
}));

jest.mock('@entities/activity/lib/services/mediaFilesCleanerInstance', () => ({
  getDefaultMediaFilesCleaner: () => ({
    cleanUpByStorageKey: mockCleanUpByStorageKey,
  }),
}));

jest.mock('@entities/unity/lib/offline/meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: () => mockMeritRecord,
}));

jest.mock('@entities/unity/lib/offline/cleanupMeritOffline', () => ({
  clearAllMeritOfflineData: jest.fn(() => Promise.resolve()),
}));

describe('clearEntityRecordStorages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("wipes the previous user's MERIT offline files", async () => {
    await clearEntityRecordStorages();

    expect(clearAllMeritOfflineData).toHaveBeenCalledTimes(1);
    expect(clearAllMeritOfflineData).toHaveBeenCalledWith(mockMeritRecord);
  });

  it('still clears activity and flow progress', async () => {
    await clearEntityRecordStorages();

    expect(mockCleanUpByStorageKey).toHaveBeenCalledWith('progress-key');
    expect(mockActivityStorage.clearAll).toHaveBeenCalledTimes(1);
    expect(mockFlowStorage.clearAll).toHaveBeenCalledTimes(1);
  });
});
