import { downloadFile } from '../downloadFile';

const mockFetch = jest.fn();
const mockExists = jest.fn();
const mockUnlink = jest.fn();
const mockMv = jest.fn();
jest.mock('react-native-file-access', () => ({
  FileSystem: {
    fetch: (...args: unknown[]): unknown => mockFetch(...args),
    exists: (...args: unknown[]): unknown => mockExists(...args),
    unlink: (...args: unknown[]): unknown => mockUnlink(...args),
    mv: (...args: unknown[]): unknown => mockMv(...args),
  },
}));

// Skip the real wait between retries.
jest.mock('@app/shared/lib/utils/common', () => ({
  ...jest.requireActual<object>('@app/shared/lib/utils/common'),
  wait: () => Promise.resolve(),
}));

const URL = 'https://example.com/dots.png';
const FINAL_PATH = '/documents/merit/item-1/dots.png';
const TEMP_PATH = `${FINAL_PATH}.download`;

const okResponse = { ok: true, status: 200 };
const notFoundResponse = { ok: false, status: 404 };

describe('downloadFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExists.mockResolvedValue(false);
    mockUnlink.mockResolvedValue(undefined);
    mockMv.mockResolvedValue(undefined);
  });

  it('downloads to a temp file, then moves it into place', async () => {
    mockFetch.mockResolvedValue(okResponse);

    await downloadFile(URL, FINAL_PATH);

    expect(mockFetch).toHaveBeenCalledWith(URL, { path: TEMP_PATH });
    expect(mockMv).toHaveBeenCalledWith(TEMP_PATH, FINAL_PATH);
  });

  it('replaces a file already at the final path', async () => {
    mockFetch.mockResolvedValue(okResponse);
    mockExists.mockResolvedValue(true);

    await downloadFile(URL, FINAL_PATH);

    expect(mockUnlink).toHaveBeenCalledWith(FINAL_PATH);
    expect(mockMv).toHaveBeenCalledWith(TEMP_PATH, FINAL_PATH);
  });

  it('retries after a failure and succeeds', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(okResponse);

    await downloadFile(URL, FINAL_PATH);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    // The partial file from the failed try is thrown away.
    expect(mockUnlink).toHaveBeenCalledWith(TEMP_PATH);
    expect(mockMv).toHaveBeenCalledWith(TEMP_PATH, FINAL_PATH);
  });

  it('gives up after 3 tries and never moves a file into place', async () => {
    mockFetch.mockResolvedValue(notFoundResponse);

    await expect(downloadFile(URL, FINAL_PATH)).rejects.toThrow(
      'after 3 attempts: Error: HTTP 404',
    );

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockMv).not.toHaveBeenCalled();
  });
});
