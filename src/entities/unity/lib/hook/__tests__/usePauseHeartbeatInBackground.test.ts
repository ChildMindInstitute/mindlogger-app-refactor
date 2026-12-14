import { AppState, AppStateStatus } from 'react-native';

import { renderHook } from '@testing-library/react-native';

import { usePauseHeartbeatInBackground } from '../usePauseHeartbeatInBackground';

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({ log: jest.fn() }),
}));

describe('usePauseHeartbeatInBackground', () => {
  let changeAppState: (status: AppStateStatus) => void;

  const startHeartbeat = jest.fn();
  const stopHeartbeat = jest.fn();
  const isHeartbeatRunning = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => {
      changeAppState = cb;
      return { remove: jest.fn() };
    });
  });

  const render = () =>
    renderHook(() =>
      usePauseHeartbeatInBackground({
        startHeartbeat,
        stopHeartbeat,
        isHeartbeatRunning,
      }),
    );

  test('stops a running heartbeat in the background and restarts it on return', () => {
    isHeartbeatRunning.mockReturnValue(true);
    render();

    changeAppState('background');
    expect(stopHeartbeat).toHaveBeenCalledTimes(1);

    changeAppState('active');
    expect(startHeartbeat).toHaveBeenCalledTimes(1);
  });

  test('does not start a heartbeat that was not running', () => {
    isHeartbeatRunning.mockReturnValue(false);
    render();

    changeAppState('background');
    changeAppState('active');

    expect(stopHeartbeat).not.toHaveBeenCalled();
    expect(startHeartbeat).not.toHaveBeenCalled();
  });
});
