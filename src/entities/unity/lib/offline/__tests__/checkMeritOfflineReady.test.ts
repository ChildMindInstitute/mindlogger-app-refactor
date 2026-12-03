import { checkMeritOfflineReady } from '../checkMeritOfflineReady';
import { getMeritConfigHash } from '../MeritOfflineRecord';
import {
  MeritMocks,
  createRecord,
  dotsImage,
  mockFileSystem,
} from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

const ITEM_ID = 'item-1';
const CONFIG = '{ "m_sTaskName": "MiniTask" }';
const SOURCE = {
  appletId: 'applet-1',
  configHash: getMeritConfigHash(CONFIG),
  appletVersion: '2.1.0',
};
// What the task about to open expects: the config the files came from.
const EXPECTED = { configText: CONFIG, appletVersion: SOURCE.appletVersion };

// A record where ITEM_ID's download started but never finished.
const createStartedRecord = () => {
  const record = createRecord();
  record.start(ITEM_ID, SOURCE);
  return record;
};

// A record with a finished download for ITEM_ID.
const createCompleteRecord = () => {
  const record = createStartedRecord();
  record.addAsset(ITEM_ID, dotsImage);
  record.markComplete(ITEM_ID);
  return record;
};

describe('checkMeritOfflineReady', () => {
  beforeEach(() => {
    mockFileSystem.exists.mockResolvedValue(true);
  });

  it('is ready when complete, current, and every file is on disk', async () => {
    const result = await checkMeritOfflineReady(
      ITEM_ID,
      EXPECTED,
      createCompleteRecord(),
    );

    expect(result).toMatchObject({ ready: true });
    expect(mockFileSystem.exists).toHaveBeenCalledWith(
      '/documents/merit/item-1/111.png',
    );
  });

  it.each([
    {
      when: 'the item was never downloaded',
      reason: 'not-downloaded',
      makeRecord: createRecord,
    },
    {
      when: 'the download did not finish',
      reason: 'incomplete',
      makeRecord: createStartedRecord,
    },
    {
      when: 'the applet version changed',
      reason: 'outdated',
      appletVersion: '2.2.0',
    },
    {
      // e.g. a resumed activity still runs the config from before an update
      when: 'the config differs from the one the files came from',
      reason: 'outdated',
      configText: '{ "m_sTaskName": "Older" }',
    },
    {
      when: 'a file was deleted from disk',
      reason: 'missing-files',
      onDisk: false,
    },
  ])(
    'is not ready when $when',
    async ({
      reason,
      makeRecord = createCompleteRecord,
      configText = CONFIG,
      appletVersion = SOURCE.appletVersion,
      onDisk = true,
    }) => {
      mockFileSystem.exists.mockResolvedValue(onDisk);

      const result = await checkMeritOfflineReady(
        ITEM_ID,
        { configText, appletVersion },
        makeRecord(),
      );

      expect(result).toEqual({ ready: false, reason });
    },
  );
});
