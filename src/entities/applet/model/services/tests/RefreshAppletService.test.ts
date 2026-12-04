import { QueryClient } from '@tanstack/react-query';

import { removeMissingMeritItems } from '@app/entities/unity/lib/offline/cleanupMeritOffline';
import {
  collectMeritItems,
  syncMeritOfflineAssets,
} from '@app/entities/unity/lib/offline/syncMeritOfflineAssets';
import { toAxiosResponse } from '@app/shared/api/utils';
import {
  getAppletBaseInfoKey,
  getAppletDetailsKey,
} from '@app/shared/lib/utils/reactQueryHelpers';
import { IAppletProgressSyncService } from '@entities/applet/model/services/IAppletProgressSyncService';

import { RefreshAppletService } from '../RefreshAppletService';
import { RefreshOptimization } from '../RefreshOptimization';

jest.mock('@georstat/react-native-image-cache', () => ({
  CacheManager: { prefetch: jest.fn() },
}));

// MERIT offline downloads are covered by their own tests; here we only check
// which of them the refresh calls.
jest.mock('@app/entities/unity/lib/offline/cleanupMeritOffline', () => ({
  removeMissingMeritItems: jest.fn().mockResolvedValue(undefined),
}));
const mockMeritRecord = { name: 'merit offline record' };
jest.mock('@app/entities/unity/lib/offline/meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: () => mockMeritRecord,
}));
jest.mock('@app/entities/unity/lib/offline/syncMeritOfflineAssets', () => ({
  collectMeritItems: jest.fn(() => []),
  syncMeritOfflineAssets: jest.fn().mockResolvedValue(undefined),
}));

const mockCollectAppletInternals = jest.fn();
jest.mock('../RefreshDataCollector', () => ({
  RefreshDataCollector: jest.fn().mockImplementation(() => ({
    collectAppletInternals: mockCollectAppletInternals,
  })),
}));

const APPLET_ID = 'applet-1';
const appletDto = { id: APPLET_ID, displayName: 'Applet', version: '2.0.0' };

const savedBaseInfo = { data: { result: { id: APPLET_ID, version: '1.0.0' } } };
const freshBaseInfo = { data: { result: { id: APPLET_ID, version: '2.0.0' } } };

// What RefreshDataCollector returns for an applet with no activities.
const appletInternals = {
  appletId: APPLET_ID,
  appletDetails: { id: APPLET_ID, activities: [] },
  activities: [],
  respondentMeta: {},
  imageUrls: [],
};

const getAppletBaseInfo = jest.fn();
const logger = { log: jest.fn(), info: jest.fn(), warn: jest.fn() };

// A fresh query client for each test.
let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { cacheTime: Infinity, staleTime: Infinity } },
  });
  mockCollectAppletInternals.mockResolvedValue(appletInternals);
});

afterEach(() => {
  queryClient.clear();
});

const createService = () =>
  new RefreshAppletService(
    queryClient,
    logger as never,
    { sync: jest.fn() } as unknown as IAppletProgressSyncService,
    { getAppletBaseInfo } as never,
    {} as never,
  );

// Runs one applet through the refresh. `full` picks the full or partial path.
const refresh = (full: boolean) =>
  createService().refreshApplet(
    appletDto as never,
    { appletEvents: { [APPLET_ID]: toAxiosResponse({ result: {} }) } } as never,
    {
      appletAssignments: { [APPLET_ID]: toAxiosResponse({ result: {} }) },
    } as never,
    { appletEntities: {} } as never,
    { shouldBeFullyUpdated: () => full } as unknown as RefreshOptimization,
  );

// Lets the background base info fetch finish.
const flushPromises = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

const baseInfoState = () =>
  queryClient.getQueryState(getAppletBaseInfoKey(APPLET_ID));

const saveBaseInfo = () =>
  queryClient.setQueryData(getAppletBaseInfoKey(APPLET_ID), savedBaseInfo);

// A partial refresh only runs for applets whose details are already saved.
const saveAppletDetails = () =>
  queryClient.setQueryData(
    getAppletDetailsKey(APPLET_ID),
    toAxiosResponse({ result: { id: APPLET_ID, activities: [] } }),
  );

describe('RefreshAppletService base info (M2-11274)', () => {
  describe('full refresh', () => {
    it('saves fresh base info so the applet can open offline', async () => {
      saveBaseInfo();
      getAppletBaseInfo.mockResolvedValue(freshBaseInfo);

      await refresh(true);
      await flushPromises();

      expect(getAppletBaseInfo).toHaveBeenCalledWith({ appletId: APPLET_ID });
      expect(baseInfoState()?.data).toEqual(freshBaseInfo);
      expect(baseInfoState()?.isInvalidated).toBe(false);
    });

    it("doesn't wait for the base info download", async () => {
      getAppletBaseInfo.mockReturnValue(new Promise(() => {}));

      await expect(refresh(true)).resolves.toBeUndefined();
    });
  });

  describe('partial refresh', () => {
    beforeEach(() => {
      saveAppletDetails();
    });

    it('marks a saved copy out of date without downloading it', async () => {
      saveBaseInfo();

      await refresh(false);

      expect(getAppletBaseInfo).not.toHaveBeenCalled();
      expect(baseInfoState()?.data).toEqual(savedBaseInfo);
      expect(baseInfoState()?.isInvalidated).toBe(true);
    });

    it('downloads base info when none is saved', async () => {
      getAppletBaseInfo.mockResolvedValue(freshBaseInfo);

      await refresh(false);
      await flushPromises();

      expect(getAppletBaseInfo).toHaveBeenCalledWith({ appletId: APPLET_ID });
      expect(baseInfoState()?.data).toEqual(freshBaseInfo);
    });
  });
});

describe('RefreshAppletService MERIT offline files (M2-11274)', () => {
  const meritItem = { itemId: 'item-1', configText: '{}' };
  beforeEach(() => {
    getAppletBaseInfo.mockResolvedValue(freshBaseInfo);
    (collectMeritItems as jest.Mock).mockReturnValue([meritItem]);
  });

  // Cached activities can have gaps, so a missing item there must never be
  // treated as deleted.
  it('a partial refresh downloads from cached activities but never removes items', async () => {
    saveAppletDetails();

    await refresh(false);
    await flushPromises();

    expect(removeMissingMeritItems).not.toHaveBeenCalled();
    expect(syncMeritOfflineAssets).toHaveBeenCalledWith(
      APPLET_ID,
      [meritItem],
      appletDto.version,
      mockMeritRecord,
    );
  });
});
