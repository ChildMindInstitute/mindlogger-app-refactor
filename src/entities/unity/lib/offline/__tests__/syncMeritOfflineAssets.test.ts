import { createMMKV } from 'react-native-mmkv';

import { ActivityDto } from '@app/shared/api/services/IActivityService';

import { DownloadedMeritAsset } from '../downloadMeritTask';
import { MeritOfflineRecord } from '../MeritOfflineRecord';
import {
  collectMeritItems,
  syncMeritOfflineAssets,
} from '../syncMeritOfflineAssets';

const mockDownloadMeritTask = jest.fn();
jest.mock('../downloadMeritTask', () => ({
  downloadMeritTask: (...args: unknown[]): unknown =>
    mockDownloadMeritTask(...args),
}));

jest.mock('../meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: jest.fn(),
}));

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({
    log: jest.fn(),
    warn: jest.fn(),
  }),
}));

const ITEM = { itemId: 'item-1', configUrl: 'https://example.com/config.json' };
const VERSION = '2.1.0';

const dotsImage: DownloadedMeritAsset = {
  resourceSetType: 4,
  resourceSetName: 'Maske',
  resourceName: 'Dots',
  kind: 'image',
  url: 'https://example.com/dots.png',
  relativePath: 'merit/item-1/111.png',
};

// A download that reports one file, then succeeds.
const succeedingDownload = (
  _itemId: string,
  _configUrl: string,
  options: { onAssetSaved: (asset: DownloadedMeritAsset) => void },
) => {
  options.onAssetSaved(dotsImage);
  return Promise.resolve();
};

// A fresh in-memory record for each test.
const createRecord = () => MeritOfflineRecord(createMMKV({ id: 'test' }));

describe('collectMeritItems', () => {
  it('returns only Unity items that have a config URL', () => {
    const activities = [
      {
        items: [
          { id: 'text-1', responseType: 'text', config: {} },
          {
            id: 'unity-1',
            responseType: 'unity',
            config: { file: 'https://example.com/a.json' },
          },
          { id: 'unity-2', responseType: 'unity', config: { file: '' } },
        ],
      },
      {
        items: [
          {
            id: 'unity-3',
            responseType: 'unity',
            config: { file: 'https://example.com/b.json' },
          },
        ],
      },
    ] as unknown as ActivityDto[];

    expect(collectMeritItems(activities)).toEqual([
      { itemId: 'unity-1', configUrl: 'https://example.com/a.json' },
      { itemId: 'unity-3', configUrl: 'https://example.com/b.json' },
    ]);
  });
});

describe('syncMeritOfflineAssets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDownloadMeritTask.mockImplementation(succeedingDownload);
  });

  it('downloads a new item, records its files, and marks it complete', async () => {
    const record = createRecord();

    await syncMeritOfflineAssets([ITEM], VERSION, record);

    expect(mockDownloadMeritTask).toHaveBeenCalledWith(
      ITEM.itemId,
      ITEM.configUrl,
      expect.anything(),
    );
    expect(record.get(ITEM.itemId)).toMatchObject({
      configUrl: ITEM.configUrl,
      appletVersion: VERSION,
      assets: [dotsImage],
      complete: true,
    });
  });

  it('skips an item that is complete and up to date', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets([ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    await syncMeritOfflineAssets([ITEM], VERSION, record);

    expect(mockDownloadMeritTask).not.toHaveBeenCalled();
  });

  it('downloads again when the applet version changes', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets([ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    await syncMeritOfflineAssets([ITEM], '2.2.0', record);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
    expect(record.get(ITEM.itemId)?.appletVersion).toBe('2.2.0');
  });

  it('downloads again when the config URL changes', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets([ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    const updatedItem = { ...ITEM, configUrl: 'https://example.com/v2.json' };
    await syncMeritOfflineAssets([updatedItem], VERSION, record);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
    expect(record.get(ITEM.itemId)?.configUrl).toBe(updatedItem.configUrl);
  });

  it('leaves a failed item incomplete and retries it next time', async () => {
    const record = createRecord();
    mockDownloadMeritTask.mockRejectedValueOnce(new Error('offline'));

    await syncMeritOfflineAssets([ITEM], VERSION, record);
    expect(record.get(ITEM.itemId)?.complete).toBe(false);

    await syncMeritOfflineAssets([ITEM], VERSION, record);
    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(2);
    expect(record.get(ITEM.itemId)?.complete).toBe(true);
  });

  it('keeps going with the next item when one fails', async () => {
    const record = createRecord();
    const otherItem = {
      itemId: 'item-2',
      configUrl: 'https://example.com/other.json',
    };
    mockDownloadMeritTask.mockRejectedValueOnce(new Error('offline'));

    await syncMeritOfflineAssets([ITEM, otherItem], VERSION, record);

    expect(record.get(ITEM.itemId)?.complete).toBe(false);
    expect(record.get(otherItem.itemId)?.complete).toBe(true);
  });

  it('does not download the same item twice when refreshes overlap', async () => {
    const record = createRecord();
    let finishDownload: () => void = () => {};
    mockDownloadMeritTask.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishDownload = resolve;
        }),
    );

    const firstSync = syncMeritOfflineAssets([ITEM], VERSION, record);
    await syncMeritOfflineAssets([ITEM], VERSION, record);
    finishDownload();
    await firstSync;

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
  });
});
