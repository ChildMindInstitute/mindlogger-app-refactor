import { readFileSync } from 'fs';
import { join } from 'path';

import { downloadMeritTask } from '../downloadMeritTask';
import { buildAssetPaths } from '../meritPaths';

const mockIsDir = jest.fn();
const mockMkdir = jest.fn();
const mockReadFile = jest.fn();
const mockExists = jest.fn();
jest.mock('react-native-file-access', () => ({
  Dirs: { DocumentDir: '/documents' },
  FileSystem: {
    isDir: (...args: unknown[]): unknown => mockIsDir(...args),
    mkdir: (...args: unknown[]): unknown => mockMkdir(...args),
    readFile: (...args: unknown[]): unknown => mockReadFile(...args),
    exists: (...args: unknown[]): unknown => mockExists(...args),
  },
}));

const mockDownloadFile = jest.fn();
jest.mock('../downloadFile', () => ({
  downloadFile: (...args: unknown[]): unknown => mockDownloadFile(...args),
}));

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({
    log: jest.fn(),
    warn: jest.fn(),
  }),
}));

const ITEM_ID = 'item-1';
const CONFIG_URL = 'https://example.com/config.json';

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

// URLs passed to downloadFile, in call order.
const downloadedUrls = () =>
  mockDownloadFile.mock.calls.map(([url]) => url as string);

describe('downloadMeritTask', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsDir.mockResolvedValue(true);
    mockMkdir.mockResolvedValue('');
    mockExists.mockResolvedValue(false);
    mockReadFile.mockResolvedValue(miniConfig);
    mockDownloadFile.mockResolvedValue(undefined);
  });

  it('downloads the config, then every file it references', async () => {
    const result = await downloadMeritTask(ITEM_ID, CONFIG_URL);

    expect(mockDownloadFile.mock.calls).toEqual([
      [CONFIG_URL, '/documents/merit/item-1/config.json'],
      [CROSS, savedAt(CROSS)],
      [DOTS, savedAt(DOTS)],
      [BEEP, savedAt(BEEP)],
      [RIGHT, savedAt(RIGHT)],
    ]);

    expect(result.configRelativePath).toBe('merit/item-1/config.json');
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

  it('creates the merit folders when they do not exist', async () => {
    mockIsDir.mockResolvedValue(false);

    await downloadMeritTask(ITEM_ID, CONFIG_URL);

    expect(mockMkdir).toHaveBeenCalledWith('/documents/merit');
    expect(mockMkdir).toHaveBeenCalledWith('/documents/merit/item-1');
  });

  it('skips files already on disk but still reports them', async () => {
    mockExists.mockImplementation((path: string) =>
      Promise.resolve(path === savedAt(DOTS)),
    );
    const onAssetSaved = jest.fn();

    await downloadMeritTask(ITEM_ID, CONFIG_URL, { onAssetSaved });

    expect(downloadedUrls()).not.toContain(DOTS);
    expect(onAssetSaved).toHaveBeenCalledWith(
      expect.objectContaining({ resourceName: 'Dots', kind: 'image' }),
    );
  });

  it('downloads a URL shared by two resources only once', async () => {
    const sharedUrl = 'https://example.com/arrow.png';
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        m_TaskData: {
          m_task2d: {
            m_listResourceSets: [
              {
                getName: 'Crit',
                m_resourceType: 2,
                m_listResourceSetRoots: [{ criticalRes: { rid: 1 } }],
              },
              {
                getName: 'ComCrit',
                m_resourceType: 3,
                m_listResourceSetRoots: [{ compoundRes: { rid: 2 } }],
              },
            ],
          },
        },
        references: {
          RefIds: [
            { rid: 1, data: { m_sName: 'Right', m_sImageURL: sharedUrl } },
            { rid: 2, data: { m_sName: 'Right', m_sImageURL: sharedUrl } },
          ],
        },
      }),
    );
    const onAssetSaved = jest.fn();

    const result = await downloadMeritTask(ITEM_ID, CONFIG_URL, {
      onAssetSaved,
    });

    expect(downloadedUrls().filter(url => url === sharedUrl)).toHaveLength(1);
    expect(onAssetSaved).toHaveBeenCalledTimes(2);
    expect(result.assets[0].relativePath).toBe(result.assets[1].relativePath);
  });

  it('throws when a file fails, after trying the rest', async () => {
    mockDownloadFile.mockImplementation((url: string) =>
      url === BEEP ? Promise.reject(new Error('HTTP 404')) : Promise.resolve(),
    );
    const onAssetSaved = jest.fn();

    await expect(
      downloadMeritTask(ITEM_ID, CONFIG_URL, { onAssetSaved }),
    ).rejects.toThrow('1 of 4 files failed to download');

    // The other three files were still downloaded and reported.
    expect(mockDownloadFile).toHaveBeenCalledWith(RIGHT, savedAt(RIGHT));
    expect(onAssetSaved).toHaveBeenCalledTimes(3);
  });

  it('throws when the config cannot be downloaded', async () => {
    mockDownloadFile.mockRejectedValueOnce(new Error('HTTP 500'));

    await expect(downloadMeritTask(ITEM_ID, CONFIG_URL)).rejects.toThrow(
      'HTTP 500',
    );
    expect(mockDownloadFile).toHaveBeenCalledTimes(1);
  });
});
