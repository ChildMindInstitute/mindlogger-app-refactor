import { createMMKV } from 'react-native-mmkv';

import { ActivityDto } from '@app/shared/api/services/IActivityService';

import { DownloadedMeritAsset } from '../downloadMeritTask';
import { MeritOfflineRecord, getMeritConfigHash } from '../MeritOfflineRecord';
import {
  collectMeritItems,
  syncMeritOfflineAssets,
} from '../syncMeritOfflineAssets';

const mockDownloadMeritTask = jest.fn();
jest.mock('../downloadMeritTask', () => ({
  downloadMeritTask: (...args: unknown[]): unknown =>
    mockDownloadMeritTask(...args),
}));

const mockRemoveUnusedMeritFiles = jest.fn();
jest.mock('../cleanupMeritOffline', () => ({
  removeUnusedMeritFiles: (...args: unknown[]): unknown =>
    mockRemoveUnusedMeritFiles(...args),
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

const ITEM = { itemId: 'item-1', configText: '{ "m_sTaskName": "MiniTask" }' };
const APPLET_ID = 'applet-1';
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
  _configText: string,
  options: { onAssetSaved: (asset: DownloadedMeritAsset) => void },
) => {
  options.onAssetSaved(dotsImage);
  return Promise.resolve({ assets: [dotsImage] });
};

// A fresh in-memory record for each test.
const createRecord = () => MeritOfflineRecord(createMMKV({ id: 'test' }));

describe('collectMeritItems', () => {
  it('returns only Unity items that have a config', () => {
    const activities = [
      {
        items: [
          { id: 'text-1', responseType: 'text', config: {} },
          {
            id: 'unity-1',
            responseType: 'unity',
            config: { file: '{ "a": 1 }' },
          },
          { id: 'unity-2', responseType: 'unity', config: { file: '' } },
        ],
      },
      {
        items: [
          {
            id: 'unity-3',
            responseType: 'unity',
            config: { file: '{ "b": 2 }' },
          },
        ],
      },
    ] as unknown as ActivityDto[];

    expect(collectMeritItems(activities)).toEqual([
      { itemId: 'unity-1', configText: '{ "a": 1 }' },
      { itemId: 'unity-3', configText: '{ "b": 2 }' },
    ]);
  });
});

describe('syncMeritOfflineAssets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDownloadMeritTask.mockImplementation(succeedingDownload);
    mockRemoveUnusedMeritFiles.mockResolvedValue(undefined);
  });

  it('downloads a new item, records its files, and marks it complete', async () => {
    const record = createRecord();

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);

    expect(mockDownloadMeritTask).toHaveBeenCalledWith(
      ITEM.itemId,
      ITEM.configText,
      expect.anything(),
    );
    expect(record.get(ITEM.itemId)).toMatchObject({
      appletId: APPLET_ID,
      configHash: getMeritConfigHash(ITEM.configText),
      appletVersion: VERSION,
      assets: [dotsImage],
      complete: true,
    });
  });

  it('deletes files the new config no longer uses', async () => {
    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, createRecord());

    expect(mockRemoveUnusedMeritFiles).toHaveBeenCalledWith(ITEM.itemId, [
      dotsImage.relativePath,
    ]);
  });

  it('stays complete when deleting unused files fails', async () => {
    const record = createRecord();
    mockRemoveUnusedMeritFiles.mockRejectedValueOnce(new Error('disk error'));

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);

    expect(record.get(ITEM.itemId)?.complete).toBe(true);
  });

  it('skips an item that is complete and up to date', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);

    expect(mockDownloadMeritTask).not.toHaveBeenCalled();
  });

  it('downloads again when the applet version changes', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], '2.2.0', record);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
    expect(record.get(ITEM.itemId)?.appletVersion).toBe('2.2.0');
  });

  it('downloads again when the config changes', async () => {
    const record = createRecord();
    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);
    mockDownloadMeritTask.mockClear();

    const editedItem = { ...ITEM, configText: '{ "m_sTaskName": "Edited" }' };
    await syncMeritOfflineAssets(APPLET_ID, [editedItem], VERSION, record);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
    expect(record.get(ITEM.itemId)?.configHash).toBe(
      getMeritConfigHash(editedItem.configText),
    );
  });

  it('leaves a failed item incomplete and retries it next time', async () => {
    const record = createRecord();
    mockDownloadMeritTask.mockRejectedValueOnce(new Error('offline'));

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);
    expect(record.get(ITEM.itemId)?.complete).toBe(false);

    await syncMeritOfflineAssets(APPLET_ID, [ITEM], VERSION, record);
    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(2);
    expect(record.get(ITEM.itemId)?.complete).toBe(true);
  });

  it('keeps going with the next item when one fails', async () => {
    const record = createRecord();
    const otherItem = { itemId: 'item-2', configText: '{ "b": 2 }' };
    mockDownloadMeritTask.mockRejectedValueOnce(new Error('offline'));

    await syncMeritOfflineAssets(APPLET_ID, [ITEM, otherItem], VERSION, record);

    expect(record.get(ITEM.itemId)?.complete).toBe(false);
    expect(record.get(otherItem.itemId)?.complete).toBe(true);
  });

  it('does not download the same item twice when refreshes overlap', async () => {
    const record = createRecord();
    let finishDownload: (value: {
      assets: DownloadedMeritAsset[];
    }) => void = () => {};
    mockDownloadMeritTask.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishDownload = resolve;
        }),
    );

    const firstSync = syncMeritOfflineAssets(
      APPLET_ID,
      [ITEM],
      VERSION,
      record,
    );
    // The second sync waits for the running download instead of starting
    // its own, so it can only finish after the first download does.
    let secondDone = false;
    const secondSync = syncMeritOfflineAssets(
      APPLET_ID,
      [ITEM],
      VERSION,
      record,
    ).then(() => {
      secondDone = true;
    });

    await Promise.resolve();
    expect(secondDone).toBe(false);

    finishDownload({ assets: [] });
    await Promise.all([firstSync, secondSync]);

    expect(secondDone).toBe(true);
    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
  });
});
