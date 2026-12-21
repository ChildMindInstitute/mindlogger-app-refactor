import { removeUnusedMeritFiles } from '../cleanupMeritOffline';
import { DownloadedMeritAsset, downloadMeritTask } from '../downloadMeritTask';
import { IMeritOfflineRecord } from '../IMeritOfflineRecord';
import { getMeritConfigHash } from '../MeritOfflineRecord';
import { syncMeritOfflineAssets } from '../syncMeritOfflineAssets';
import {
  MeritMocks,
  createRecord,
  dotsImage,
  mockFileSystem,
} from '../testUtils/meritTestData';

// FileSystem.exists says whether saved files are still on disk (read by
// checkMeritOfflineReady).
jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

jest.mock(
  '@app/shared/lib/services/loggerInstance',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').logger,
);

jest.mock('../downloadMeritTask', () => ({ downloadMeritTask: jest.fn() }));

jest.mock('../cleanupMeritOffline', () => ({
  removeUnusedMeritFiles: jest.fn(),
}));

jest.mock('../meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: jest.fn(),
}));

const mockDownloadMeritTask = downloadMeritTask as jest.Mock;
const mockRemoveUnusedMeritFiles = removeUnusedMeritFiles as jest.Mock;

const ITEM = { itemId: 'item-1', configText: '{ "m_sTaskName": "MiniTask" }' };
const APPLET_ID = 'applet-1';
const VERSION = '2.1.0';

type DownloadOptions = { onAssetSaved: (asset: DownloadedMeritAsset) => void };

// A download that saves one file and succeeds.
const downloadOneFile = (
  _: string,
  __: string,
  { onAssetSaved }: DownloadOptions,
) => {
  onAssetSaved(dotsImage);
  return Promise.resolve({ assets: [dotsImage] });
};

// Makes the next download wait until the returned function is called.
const holdNextDownload = () => {
  let finish: (value: { assets: DownloadedMeritAsset[] }) => void = () => {};
  mockDownloadMeritTask.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  return () => finish({ assets: [] });
};

// Lets pending promises run until the first download has started (the sync
// checks the disk before downloading).
const waitForDownloadStart = async () => {
  for (let i = 0; i < 50 && !mockDownloadMeritTask.mock.calls.length; i++) {
    await Promise.resolve();
  }
};

// ITEM after its task was edited: same item, different config.
const NEWER_ITEM = { ...ITEM, configText: '{ "m_sTaskName": "MiniTask v2" }' };

// Syncs an item (ITEM by default) for applet-1 at the given version.
const syncItem = (
  record: IMeritOfflineRecord,
  version = VERSION,
  item = ITEM,
) => syncMeritOfflineAssets(APPLET_ID, [item], version, record);

// A record where ITEM has already been downloaded once at VERSION. Clears
// that first download from the mock so tests only see what happens next.
const createSyncedRecord = async () => {
  const record = createRecord();
  await syncItem(record);
  mockDownloadMeritTask.mockClear();
  return record;
};

describe('syncMeritOfflineAssets', () => {
  beforeEach(() => {
    mockFileSystem.exists.mockResolvedValue(true);
    mockDownloadMeritTask.mockImplementation(downloadOneFile);
    mockRemoveUnusedMeritFiles.mockResolvedValue(undefined);
  });

  it('downloads a new item, records its files, and marks it complete', async () => {
    const record = createRecord();

    await syncItem(record);

    expect(mockDownloadMeritTask).toHaveBeenCalledWith(
      ITEM.itemId,
      ITEM.configText,
      expect.anything(),
    );
    expect(record.get(ITEM.itemId)).toMatchObject({
      appletId: APPLET_ID,
      appletVersion: VERSION,
      assets: [dotsImage],
      complete: true,
    });
    // Files from an older config that this one doesn't use get deleted.
    expect(mockRemoveUnusedMeritFiles).toHaveBeenCalledWith(ITEM.itemId, [
      dotsImage.relativePath,
    ]);
  });

  it('skips an item that is complete and up to date', async () => {
    const record = await createSyncedRecord();

    await syncItem(record);

    expect(mockDownloadMeritTask).not.toHaveBeenCalled();
  });

  it('downloads again when the config changes', async () => {
    const record = await createSyncedRecord();

    await syncItem(record, VERSION, NEWER_ITEM);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
    expect(record.get(ITEM.itemId)?.configHash).toBe(
      getMeritConfigHash(NEWER_ITEM.configText),
    );
  });

  it('does not download again when only the applet version changes', async () => {
    const record = await createSyncedRecord();

    await syncItem(record, '2.2.0');

    expect(mockDownloadMeritTask).not.toHaveBeenCalled();
  });

  it('downloads again when saved files were deleted from disk', async () => {
    const record = await createSyncedRecord();
    mockFileSystem.exists.mockResolvedValue(false);

    await syncItem(record);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
  });

  it('leaves a failed item incomplete and retries it next time', async () => {
    const record = createRecord();
    mockDownloadMeritTask.mockRejectedValueOnce(new Error('offline'));

    await syncItem(record);
    expect(record.get(ITEM.itemId)?.complete).toBe(false);

    await syncItem(record);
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
    const finishDownload = holdNextDownload();

    const firstSync = syncItem(record);
    // The second sync waits for the running download instead of starting
    // its own, so it can only finish after the first download does.
    let secondDone = false;
    const secondSync = syncItem(record).then(() => {
      secondDone = true;
    });

    await waitForDownloadStart();
    expect(secondDone).toBe(false);

    finishDownload();
    await Promise.all([firstSync, secondSync]);

    expect(secondDone).toBe(true);
    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(1);
  });

  it('downloads the newer config after waiting for an overlapping older one', async () => {
    const record = createRecord();
    const finishDownload = holdNextDownload();

    // A refresh brings a newer config (in version 2.2.0) while the older one
    // is still downloading.
    const firstSync = syncItem(record);
    const secondSync = syncItem(record, '2.2.0', NEWER_ITEM);

    await waitForDownloadStart();
    finishDownload();
    await Promise.all([firstSync, secondSync]);

    expect(mockDownloadMeritTask).toHaveBeenCalledTimes(2);
    expect(record.get(ITEM.itemId)).toMatchObject({
      configHash: getMeritConfigHash(NEWER_ITEM.configText),
      appletVersion: '2.2.0',
      complete: true,
    });
  });
});
