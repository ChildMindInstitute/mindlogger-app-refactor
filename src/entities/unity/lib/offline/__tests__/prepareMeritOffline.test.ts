import { checkMeritOfflineReady } from '../checkMeritOfflineReady';
import { IMeritOfflineRecord } from '../IMeritOfflineRecord';
import { prepareMeritOffline } from '../prepareMeritOffline';
import { syncMeritOfflineAssets } from '../syncMeritOfflineAssets';
import { MeritMocks, buildEntry } from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

jest.mock(
  '@app/shared/lib/services/loggerInstance',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').logger,
);

jest.mock('@app/shared/lib/utils/networkHelpers', () => ({
  isAppOnline: jest.fn(),
}));

jest.mock('../meritOfflineRecordInstance', () => ({
  getDefaultMeritOfflineRecord: jest.fn(),
}));

jest.mock('../checkMeritOfflineReady', () => ({
  checkMeritOfflineReady: jest.fn(),
}));

jest.mock('../syncMeritOfflineAssets', () => ({
  syncMeritOfflineAssets: jest.fn(),
}));

const mockCheck = checkMeritOfflineReady as jest.Mock;
const mockSync = syncMeritOfflineAssets as jest.Mock;

const expectedLinks = {
  m_listOfflineResourceLinks: [
    {
      m_resourceSetType: 4,
      m_sResourceSetName: 'Maske',
      m_sResourcePath: 'file:///documents/merit/item-1/111.png',
      m_sResourceName: 'Dots',
      m_sAudioResourceLink: '',
    },
  ],
};

const input = {
  itemId: 'item-1',
  appletId: 'applet-1',
  appletVersion: '2.1.0',
  configText: '{"config": true}',
};

const createDependencies = (online: boolean) => ({
  record: {} as IMeritOfflineRecord,
  isOnline: jest.fn().mockResolvedValue(online),
});

describe('prepareMeritOffline', () => {
  beforeEach(() => {
    mockSync.mockResolvedValue(undefined);
  });

  it.each(['itemId', 'appletVersion', 'configText'])(
    'skips when %s is missing',
    async missing => {
      await expect(
        prepareMeritOffline(
          { ...input, [missing]: undefined },
          createDependencies(true),
        ),
      ).resolves.toEqual({ status: 'skipped' });
      expect(mockCheck).not.toHaveBeenCalled();
    },
  );

  it('is ready without downloading when the files are already there', async () => {
    mockCheck.mockResolvedValue({ ready: true, entry: buildEntry() });

    await expect(
      prepareMeritOffline(input, createDependencies(true)),
    ).resolves.toEqual({ status: 'ready', links: expectedLinks });
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('is not ready, without downloading, when files are missing and the phone is offline', async () => {
    mockCheck.mockResolvedValue({ ready: false, reason: 'not-downloaded' });

    await expect(
      prepareMeritOffline(input, createDependencies(false)),
    ).resolves.toEqual({ status: 'not-ready' });
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('is not ready right away when online, and downloads in the background', async () => {
    mockCheck.mockResolvedValue({ ready: false, reason: 'incomplete' });
    // A download that never finishes: the result mustn't wait for it.
    mockSync.mockReturnValue(new Promise(() => {}));
    const dependencies = createDependencies(true);

    await expect(prepareMeritOffline(input, dependencies)).resolves.toEqual({
      status: 'not-ready',
    });
    expect(mockSync).toHaveBeenCalledWith(
      'applet-1',
      [{ itemId: 'item-1', configText: '{"config": true}' }],
      '2.1.0',
      dependencies.record,
    );
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  // A resumed activity runs an older config than the saved files; refresh
  // keeps the files current, so don't replace them with the older config's.
  it("doesn't download in the background when the files are just outdated", async () => {
    mockCheck.mockResolvedValue({ ready: false, reason: 'outdated' });

    await expect(
      prepareMeritOffline(input, createDependencies(true)),
    ).resolves.toEqual({ status: 'not-ready' });
    expect(mockSync).not.toHaveBeenCalled();
  });
});
