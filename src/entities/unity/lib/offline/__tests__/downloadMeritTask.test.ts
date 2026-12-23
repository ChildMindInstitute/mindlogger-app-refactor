import { readFileSync } from 'fs';
import { join } from 'path';

import { downloadFile } from '../downloadFile';
import { downloadMeritTask } from '../downloadMeritTask';
import { buildAssetPaths } from '../meritPaths';
import { MeritMocks, mockFileSystem } from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

jest.mock('../downloadFile', () => ({ downloadFile: jest.fn() }));

jest.mock(
  '@app/shared/lib/services/loggerInstance',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').logger,
);

const mockDownloadFile = downloadFile as jest.Mock;

const ITEM_ID = 'item-1';

// Fix (1 image), Maske (image + audio), ComCrit (1 image, blank audio).
const miniConfig = readFileSync(
  join(__dirname, 'fixtures/miniMeritConfig.txt'),
  'utf8',
);

const CROSS = 'https://example.com/cross.png';
const DOTS = 'https://example.com/dots.png';
const BEEP = 'https://example.com/beep.mp3';
const RIGHT = 'https://example.com/right.png';

// Where a URL is saved, as a full path.
const savedAt = (url: string) =>
  `/documents/${buildAssetPaths(ITEM_ID, [url]).get(url)}`;

// A config with one resource whose image is at `url`.
const configWithImage = (url: string) =>
  JSON.stringify({
    m_TaskData: {
      m_task2d: {
        m_listResourceSets: [
          {
            getName: 'Crit',
            m_resourceType: 2,
            m_listResourceSetRoots: [{ criticalRes: { rid: 1 } }],
          },
        ],
      },
    },
    references: {
      RefIds: [{ rid: 1, data: { m_sName: 'Right', m_sImageURL: url } }],
    },
  });

describe('downloadMeritTask', () => {
  beforeEach(() => {
    mockFileSystem.isDir.mockResolvedValue(true);
    mockFileSystem.mkdir.mockResolvedValue('');
    mockDownloadFile.mockResolvedValue(undefined);
  });

  it('downloads every file the config references', async () => {
    const result = await downloadMeritTask(ITEM_ID, miniConfig);

    expect(mockDownloadFile.mock.calls).toEqual([
      [CROSS, savedAt(CROSS)],
      [DOTS, savedAt(DOTS)],
      [BEEP, savedAt(BEEP)],
      [RIGHT, savedAt(RIGHT)],
    ]);

    expect(
      result.assets.map(asset => [
        asset.resourceSetName,
        asset.kind,
        `/documents/${asset.relativePath}`,
      ]),
    ).toEqual([
      ['Fix', 'image', savedAt(CROSS)],
      ['Maske', 'image', savedAt(DOTS)],
      ['Maske', 'audio', savedAt(BEEP)],
      ['ComCrit', 'image', savedAt(RIGHT)],
    ]);
  });

  it('downloads GitHub page links from the raw file URL', async () => {
    const pageUrl =
      'https://github.com/natalia-muzyka/Drawing/blob/main/cursive-1.png';

    const result = await downloadMeritTask(ITEM_ID, configWithImage(pageUrl));

    expect(mockDownloadFile).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/natalia-muzyka/Drawing/refs/heads/main/cursive-1.png',
      savedAt(pageUrl),
    );
    // The asset keeps the link from the config.
    expect(result.assets[0].url).toBe(pageUrl);
  });

  it('throws when a file fails, after trying the rest', async () => {
    mockDownloadFile.mockImplementation((url: string) =>
      url === BEEP ? Promise.reject(new Error('HTTP 404')) : Promise.resolve(),
    );
    const onAssetSaved = jest.fn();

    await expect(
      downloadMeritTask(ITEM_ID, miniConfig, { onAssetSaved }),
    ).rejects.toThrow('1 of 4 files failed to download');

    // The other three files were still downloaded and reported.
    expect(mockDownloadFile).toHaveBeenCalledWith(RIGHT, savedAt(RIGHT));
    expect(onAssetSaved).toHaveBeenCalledTimes(3);
  });
});
