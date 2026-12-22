import { AppState, AppStateStatus } from 'react-native';

import { setForegroundTimeout } from '../setForegroundTimeout';

describe('setForegroundTimeout', () => {
  let changeAppState: (status: AppStateStatus) => void;
  const removeListener = jest.fn();
  const callback = jest.fn();

  const setAppState = (status: AppStateStatus) => {
    Object.defineProperty(AppState, 'currentState', {
      value: status,
      configurable: true,
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    setAppState('active');
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => {
      changeAppState = cb;
      return { remove: removeListener };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('fires after the delay while the app is in the foreground', () => {
    setForegroundTimeout(callback, 1000);

    jest.advanceTimersByTime(999);
    expect(callback).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('waits for the app to return, then starts a fresh delay', () => {
    setForegroundTimeout(callback, 1000);

    setAppState('background');
    jest.advanceTimersByTime(5000);
    expect(callback).not.toHaveBeenCalled();

    setAppState('active');
    changeAppState('active');
    jest.advanceTimersByTime(999);
    expect(callback).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  // The phone pauses timers in the background, so no time passes while the
  // app is away; when it comes back, Unity must still get the full delay
  // rather than the error firing straight away (M2-11369).
  test('starts a fresh delay when the app returns, even with timers paused', () => {
    setForegroundTimeout(callback, 1000);
    jest.advanceTimersByTime(600);

    setAppState('background');
    changeAppState('background');
    // Timers paused: no time passes while away.
    setAppState('active');
    changeAppState('active');

    jest.advanceTimersByTime(400);
    expect(callback).not.toHaveBeenCalled();

    jest.advanceTimersByTime(600);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('does not count down while the app is away', () => {
    setForegroundTimeout(callback, 1000);

    setAppState('background');
    changeAppState('background');
    jest.advanceTimersByTime(5000);

    expect(callback).not.toHaveBeenCalled();
  });

  test('waits for the app to come forward when started in the background', () => {
    setAppState('background');
    setForegroundTimeout(callback, 1000);

    jest.advanceTimersByTime(5000);
    expect(callback).not.toHaveBeenCalled();

    setAppState('active');
    changeAppState('active');
    jest.advanceTimersByTime(1000);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('fires only once and stops listening afterwards', () => {
    setForegroundTimeout(callback, 1000);
    jest.advanceTimersByTime(1000);

    changeAppState('background');
    changeAppState('active');
    jest.advanceTimersByTime(1000);

    expect(callback).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalled();
  });

  test('cancelling stops it from firing', () => {
    const cancel = setForegroundTimeout(callback, 1000);

    setAppState('background');
    jest.advanceTimersByTime(1000);
    cancel();

    expect(removeListener).toHaveBeenCalled();
    changeAppState('active');
    jest.advanceTimersByTime(1000);
    expect(callback).not.toHaveBeenCalled();
  });
});
