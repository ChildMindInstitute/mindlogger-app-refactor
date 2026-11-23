import { createMMKV } from 'react-native-mmkv';

import { checkMeritOfflineReady } from '../checkMeritOfflineReady';
import { DownloadedMeritAsset } from '../downloadMeritTask';
import { MeritOfflineRecord, getMeritConfigHash } from '../MeritOfflineRecord';

const mockExists = jest.fn();
jest.mock('react-native-file-access', () => ({
  Dirs: { DocumentDir: '/documents' },
  FileSystem: {
    exists: (...args: unknown[]): unknown => mockExists(...args),
  },
}));

const ITEM_ID = 'item-1';
const EXPECTED = {
  configText: '{ "m_sTaskName": "MiniTask" }',
  appletVersion: '2.1.0',
};

const dotsImage: DownloadedMeritAsset = {
  resourceSetType: 4,
  resourceSetName: 'Maske',
  resourceName: 'Dots',
  kind: 'image',
  url: 'https://example.com/dots.png',
  relativePath: 'merit/item-1/111.png',
};

// Starts an entry for ITEM_ID made from EXPECTED's config and version.
const startEntry = (record: ReturnType<typeof MeritOfflineRecord>) =>
  record.start(ITEM_ID, {
    appletId: 'applet-1',
    configHash: getMeritConfigHash(EXPECTED.configText),
    appletVersion: EXPECTED.appletVersion,
  });

// A record with a finished download for ITEM_ID.
const createCompleteRecord = () => {
  const record = MeritOfflineRecord(createMMKV({ id: 'test' }));
  startEntry(record);
  record.addAsset(ITEM_ID, dotsImage);
  record.markComplete(ITEM_ID);
  return record;
};

describe('checkMeritOfflineReady', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExists.mockResolvedValue(true);
  });

  it('is ready when complete, current, and every file is on disk', async () => {
    const result = await checkMeritOfflineReady(
      ITEM_ID,
      EXPECTED,
      createCompleteRecord(),
    );

    expect(result).toMatchObject({ ready: true });
    expect(mockExists).toHaveBeenCalledWith('/documents/merit/item-1/111.png');
  });

  it('is not ready when the item was never downloaded', async () => {
    const record = MeritOfflineRecord(createMMKV({ id: 'test' }));

    expect(await checkMeritOfflineReady(ITEM_ID, EXPECTED, record)).toEqual({
      ready: false,
      reason: 'not-downloaded',
    });
  });

  it('is not ready when the download did not finish', async () => {
    const record = MeritOfflineRecord(createMMKV({ id: 'test' }));
    startEntry(record);

    expect(await checkMeritOfflineReady(ITEM_ID, EXPECTED, record)).toEqual({
      ready: false,
      reason: 'incomplete',
    });
  });

  it('is not ready when the applet version changed', async () => {
    const result = await checkMeritOfflineReady(
      ITEM_ID,
      { ...EXPECTED, appletVersion: '2.2.0' },
      createCompleteRecord(),
    );

    expect(result).toEqual({ ready: false, reason: 'outdated' });
  });

  it('is not ready when the config changed', async () => {
    const result = await checkMeritOfflineReady(
      ITEM_ID,
      { ...EXPECTED, configText: '{ "m_sTaskName": "Edited" }' },
      createCompleteRecord(),
    );

    expect(result).toEqual({ ready: false, reason: 'outdated' });
  });

  it('is not ready when a file was deleted from disk', async () => {
    mockExists.mockResolvedValue(false);

    const result = await checkMeritOfflineReady(
      ITEM_ID,
      EXPECTED,
      createCompleteRecord(),
    );

    expect(result).toEqual({ ready: false, reason: 'missing-files' });
  });
});
