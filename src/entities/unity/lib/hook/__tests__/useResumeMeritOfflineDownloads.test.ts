import { useIsRestoring } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';

import { isAppOnline } from '@app/shared/lib/utils/networkHelpers';

import { resumeMeritOfflineDownloads } from '../../offline/resumeMeritOfflineDownloads';
import { useResumeMeritOfflineDownloads } from '../useResumeMeritOfflineDownloads';

jest.mock('@tanstack/react-query', () => ({
  useIsRestoring: jest.fn(),
  useQueryClient: () => 'query-client',
}));

jest.mock('@app/shared/lib/utils/networkHelpers', () => ({
  isAppOnline: jest.fn(),
}));

jest.mock('../../offline/resumeMeritOfflineDownloads', () => ({
  resumeMeritOfflineDownloads: jest.fn(),
}));

// The foreground and back-online triggers are covered by their own hooks.
jest.mock('@app/shared/lib/hooks/useOnForegroundDebounced', () => ({
  useOnForegroundDebounced: jest.fn(),
}));

jest.mock('@app/shared/lib/hooks/useOnlineEstablished', () => ({
  useOnlineEstablished: jest.fn(),
}));

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({ warn: jest.fn() }),
}));

const mockUseIsRestoring = useIsRestoring as jest.Mock;
const mockIsAppOnline = isAppOnline as jest.Mock;
const mockResume = resumeMeritOfflineDownloads as jest.Mock;

describe('useResumeMeritOfflineDownloads on app start', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAppOnline.mockResolvedValue(true);
    mockResume.mockResolvedValue(undefined);
  });

  it('waits for the saved cache to finish loading, then runs once', async () => {
    mockUseIsRestoring.mockReturnValue(true);
    const { rerender } = renderHook(() => useResumeMeritOfflineDownloads(true));

    expect(mockIsAppOnline).not.toHaveBeenCalled();

    mockUseIsRestoring.mockReturnValue(false);
    rerender({});
    await waitFor(() =>
      expect(mockResume).toHaveBeenCalledWith('query-client'),
    );

    // Later renders don't start it again.
    rerender({});
    rerender({});
    await waitFor(() => expect(mockIsAppOnline).toHaveBeenCalledTimes(1));
    expect(mockResume).toHaveBeenCalledTimes(1);
  });
});
