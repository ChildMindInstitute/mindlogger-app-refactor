import { downloadFile } from '../downloadFile';
import { MeritMocks, mockFileSystem } from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

// Skip the real wait between retries.
jest.mock('@app/shared/lib/utils/common', () => ({
  ...jest.requireActual<object>('@app/shared/lib/utils/common'),
  wait: () => Promise.resolve(),
}));

const URL = 'https://example.com/dots.png';
const FINAL_PATH = '/documents/merit/item-1/dots.png';
const TEMP_PATH = `${FINAL_PATH}.download`;

const {
  fetch: mockFetch,
  exists: mockExists,
  unlink: mockUnlink,
  mv: mockMv,
} = mockFileSystem;

const okResponse = { ok: true, status: 200 };
const notFoundResponse = { ok: false, status: 404 };

describe('downloadFile', () => {
  beforeEach(() => {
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

  it('gives up after 3 tries and never moves a file into place', async () => {
    mockFetch.mockResolvedValue(notFoundResponse);

    await expect(downloadFile(URL, FINAL_PATH)).rejects.toThrow(
      'after 3 attempts: Error: HTTP 404',
    );

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockMv).not.toHaveBeenCalled();
  });
});
