import { renderHook, waitFor } from '@testing-library/react-native';

import { resumeMeritOfflineDownloads } from '@app/entities/unity/lib/offline/resumeMeritOfflineDownloads';

import { useAutomaticRefreshOnMount } from '../useAutomaticRefreshOnMount';

const mockRefresh = jest.fn();

jest.mock('@tanstack/react-query', () => ({
  useIsRestoring: () => false,
  useQueryClient: () => 'query-client',
}));

jest.mock('@app/entities/applet/model/hooks/useRefreshMutation', () => ({
  useRefreshMutation: () => ({ mutateAsync: mockRefresh }),
}));

// An empty cache: first open or just logged in. The same `check` on every
// render, as the real hook returns.
const mockCheckCacheHasData = () => false;
jest.mock('@app/shared/lib/hooks/useCacheHasData', () => ({
  useCacheHasData: () => ({ check: mockCheckCacheHasData }),
}));

jest.mock(
  '@app/entities/unity/lib/offline/resumeMeritOfflineDownloads',
  () => ({ resumeMeritOfflineDownloads: jest.fn() }),
);

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({ error: jest.fn() }),
}));

const mockResume = resumeMeritOfflineDownloads as jest.Mock;

describe('useAutomaticRefreshOnMount', () => {
  it('keeps loading until the refresh and the MERIT downloads are done', async () => {
    mockRefresh.mockResolvedValue(undefined);

    let finishDownloads: () => void = () => {};
    mockResume.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          finishDownloads = resolve;
        }),
    );

    const { result } = renderHook(() => useAutomaticRefreshOnMount(jest.fn()));

    // The refresh is done, but downloads are still running.
    await waitFor(() =>
      expect(mockResume).toHaveBeenCalledWith('query-client'),
    );
    expect(result.current.isRefreshing).toBe(true);

    finishDownloads();
    await waitFor(() => expect(result.current.isRefreshing).toBe(false));
  });
});
