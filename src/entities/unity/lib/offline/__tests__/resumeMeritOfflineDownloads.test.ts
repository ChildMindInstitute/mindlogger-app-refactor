import { QueryClient } from '@tanstack/react-query';

import {
  getActivityDetailsKey,
  getAppletDetailsKey,
  getAppletsKey,
} from '@app/shared/lib/utils/reactQueryHelpers';

import { IMeritOfflineRecord } from '../IMeritOfflineRecord';
import { resumeMeritOfflineDownloads } from '../resumeMeritOfflineDownloads';
import { syncMeritOfflineAssets } from '../syncMeritOfflineAssets';
import { MeritMocks, createRecord } from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

jest.mock(
  '@app/shared/lib/services/loggerInstance',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').logger,
);

// Keep the real collectMeritItems; only the download itself is faked.
jest.mock('../syncMeritOfflineAssets', () => ({
  ...jest.requireActual<typeof import('../syncMeritOfflineAssets')>(
    '../syncMeritOfflineAssets',
  ),
  syncMeritOfflineAssets: jest.fn(),
}));

jest.mock('../meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: jest.fn(),
}));

const mockSync = syncMeritOfflineAssets as jest.Mock;

const unityItem = (id: string) => ({
  id,
  responseType: 'unity',
  config: { file: `{ "m_sTaskName": "${id}" }` },
});

const textItem = (id: string) => ({
  id,
  responseType: 'text',
  config: {},
});

// Saves the data a refresh leaves in the query cache: the applet list, each
// applet's details, and each activity's details. Query data is wrapped the
// way axios responses are, since getDataFromQuery reads `.data`.
const seedCache = (
  queryClient: QueryClient,
  applets: Array<{
    id: string;
    version: string;
    activities: Array<{ id: string; items: unknown[] }>;
  }>,
) => {
  queryClient.setQueryData(getAppletsKey(), {
    data: {
      result: applets.map(({ id, version }) => ({
        id,
        version,
        displayName: id,
      })),
    },
  });

  for (const applet of applets) {
    queryClient.setQueryData(getAppletDetailsKey(applet.id), {
      data: {
        result: { activities: applet.activities.map(({ id }) => ({ id })) },
      },
    });
    for (const activity of applet.activities) {
      queryClient.setQueryData(getActivityDetailsKey(activity.id), {
        data: { result: activity },
      });
    }
  }
};

describe('resumeMeritOfflineDownloads', () => {
  let queryClient: QueryClient;
  let record: IMeritOfflineRecord;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient();
    record = createRecord();
    mockSync.mockResolvedValue(undefined);
  });

  // Stops the cache's cleanup timers so jest can exit.
  afterEach(() => {
    queryClient.clear();
  });

  it('downloads the MERIT items of every cached applet', async () => {
    seedCache(queryClient, [
      {
        id: 'applet-1',
        version: '1.0.0',
        activities: [
          { id: 'activity-1', items: [unityItem('item-1'), textItem('t-1')] },
          { id: 'activity-2', items: [unityItem('item-2')] },
        ],
      },
      {
        id: 'applet-2',
        version: '3.2.0',
        activities: [{ id: 'activity-3', items: [unityItem('item-3')] }],
      },
    ]);

    await resumeMeritOfflineDownloads(queryClient, record);

    expect(mockSync).toHaveBeenCalledTimes(2);
    expect(mockSync).toHaveBeenNthCalledWith(
      1,
      'applet-1',
      [
        { itemId: 'item-1', configText: '{ "m_sTaskName": "item-1" }' },
        { itemId: 'item-2', configText: '{ "m_sTaskName": "item-2" }' },
      ],
      '1.0.0',
      record,
    );
    expect(mockSync).toHaveBeenNthCalledWith(
      2,
      'applet-2',
      [{ itemId: 'item-3', configText: '{ "m_sTaskName": "item-3" }' }],
      '3.2.0',
      record,
    );
  });

  it('keeps going when one applet fails', async () => {
    seedCache(queryClient, [
      {
        id: 'applet-1',
        version: '1.0.0',
        activities: [{ id: 'activity-1', items: [unityItem('item-1')] }],
      },
      {
        id: 'applet-2',
        version: '1.0.0',
        activities: [{ id: 'activity-2', items: [unityItem('item-2')] }],
      },
    ]);
    mockSync.mockRejectedValueOnce(new Error('disk full'));

    await resumeMeritOfflineDownloads(queryClient, record);

    expect(mockSync).toHaveBeenCalledTimes(2);
    expect(mockSync).toHaveBeenNthCalledWith(
      2,
      'applet-2',
      expect.any(Array),
      '1.0.0',
      record,
    );
  });

  it('joins a pass that is already running instead of starting another', async () => {
    seedCache(queryClient, [
      {
        id: 'applet-1',
        version: '1.0.0',
        activities: [{ id: 'activity-1', items: [unityItem('item-1')] }],
      },
    ]);

    let finish: () => void = () => {};
    mockSync.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );

    const first = resumeMeritOfflineDownloads(queryClient, record);
    const second = resumeMeritOfflineDownloads(queryClient, record);
    finish();
    await Promise.all([first, second]);

    expect(mockSync).toHaveBeenCalledTimes(1);

    // Once it's done, the next call starts a new pass.
    await resumeMeritOfflineDownloads(queryClient, record);
    expect(mockSync).toHaveBeenCalledTimes(2);
  });
});
